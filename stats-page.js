// Statistics page: animated SVG charts built from saved runs and the vocabulary,
// plus a button that copies an analysis prompt (with your stats) for any LLM.

import * as store from './store.js'
import { getCachedMeaning } from './dict.js'

const $ = (id) => document.getElementById(id)
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const MODE_LABELS = { classic: 'Classic', weakness: 'Weak spots', speed: 'Speed', reverse: 'Reverse' }
const dayKey = (t) => new Date(t).toLocaleDateString('sv')
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0)

let toast = () => {}
let onBack = () => {}

// DATA

function computeStats() {
  const sessions = store.getSessions()
  const total = sessions.reduce(
    (a, s) => ({
      sentences: a.sentences + s.sentences,
      correct: a.correct + s.correct,
      mistakes: a.mistakes + (s.mistakes || 0),
      seconds: a.seconds + s.seconds,
    }),
    { sentences: 0, correct: 0, mistakes: 0, seconds: 0 },
  )
  const withWpm = sessions.filter((s) => s.wpm > 0)
  const avgWpm = withWpm.length ? Math.round(withWpm.reduce((a, s) => a + s.wpm, 0) / withWpm.length) : 0
  const bestWpm = withWpm.reduce((m, s) => Math.max(m, s.wpm), 0)

  /** @type {Map<string, {sentences: number, correct: number}>} */
  const days = new Map()
  for (const s of sessions) {
    const d = days.get(dayKey(s.t)) || { sentences: 0, correct: 0 }
    d.sentences += s.sentences
    d.correct += s.correct
    days.set(dayKey(s.t), d)
  }
  // consecutive-day streak ending today (or yesterday)
  let dayStreak = 0
  const cursor = new Date()
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1)
  while (days.has(dayKey(cursor))) {
    dayStreak++
    cursor.setDate(cursor.getDate() - 1)
  }

  const modes = {}
  for (const s of sessions) {
    const m = (modes[s.mode] ||= { sessions: 0, sentences: 0, correct: 0, wpmSum: 0, wpmN: 0 })
    m.sessions++
    m.sentences += s.sentences
    m.correct += s.correct
    if (s.wpm) { m.wpmSum += s.wpm; m.wpmN++ }
  }

  const vocab = store.listVocab()
  const weakWords = vocab
    .filter((i) => i.type === 'word' && store.weaknessOf(i) > 0)
    .sort((a, b) => store.weaknessOf(b) - store.weaknessOf(a))
    .slice(0, 8)
  const weakKanji = vocab
    .filter((i) => i.type === 'kanji' && (i.mistakes || i.wrong))
    .sort((a, b) => (b.mistakes + 2 * b.wrong) - (a.mistakes + 2 * a.wrong))
    .slice(0, 8)

  return { sessions, total, avgWpm, bestWpm, days, dayStreak, modes, weakWords, weakKanji, vocabCounts: store.vocabCounts() }
}

function formatTime(seconds) {
  if (seconds < 60) return `${seconds}s`
  const m = Math.round(seconds / 60)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

// CHARTS (plain SVG, animated with CSS)

function speedChart(sessions) {
  const pts = sessions.filter((s) => s.wpm > 0).slice(-30)
  if (!pts.length) return '<p class="st-empty">Play a few runs to see your speed trend.</p>'
  const W = 600, H = 220, L = 36, R = 10, T = 12, B = 22
  const max = Math.max(20, Math.ceil(Math.max(...pts.map((p) => p.wpm)) / 20) * 20)
  const x = (i) => L + (pts.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (pts.length - 1))
  const y = (v) => T + (1 - v / max) * (H - T - B)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.wpm).toFixed(1)}`).join(' ')
  const area = `${line} L${x(pts.length - 1).toFixed(1)} ${H - B} L${x(0).toFixed(1)} ${H - B} Z`
  const grid = [0, 0.5, 1].map((f) => {
    const v = Math.round(max * f)
    return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="st-grid"/><text x="${L - 6}" y="${y(v) + 4}" class="st-axis" text-anchor="end">${v}</text>`
  }).join('')
  const dots = pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.wpm).toFixed(1)}" r="3.5" class="st-dot" style="--i:${i}"><title>${p.wpm} wpm · ${MODE_LABELS[p.mode] || p.mode} · ${new Date(p.t).toLocaleDateString()}</title></circle>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg" role="img" aria-label="Speed over recent runs">${grid}
    <path d="${area}" class="st-area"/><path d="${line}" pathLength="1" class="st-line"/>${dots}
    <text x="${L}" y="${H - 5}" class="st-axis">oldest</text><text x="${W - R}" y="${H - 5}" class="st-axis" text-anchor="end">latest</text></svg>`
}

function accuracyChart(days) {
  const W = 600, H = 200, L = 32, B = 24, T = 12
  const n = 14, bw = (W - L - 10) / n
  const items = []
  const d = new Date()
  d.setDate(d.getDate() - (n - 1))
  for (let i = 0; i < n; i++) {
    const rec = days.get(dayKey(d))
    items.push({ label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), date: dayKey(d), rec })
    d.setDate(d.getDate() + 1)
  }
  if (!items.some((i) => i.rec)) return '<p class="st-empty">No activity in the last 14 days.</p>'
  const bars = items.map((it, i) => {
    const bx = L + i * bw + 4
    const acc = it.rec ? pct(it.rec.correct, it.rec.sentences) : 0
    const h = ((H - T - B) * acc) / 100
    const tip = it.rec ? `${it.date}: ${acc}% of ${it.rec.sentences} sentences` : `${it.date}: no practice`
    return `<g><rect x="${bx}" y="${T}" width="${bw - 8}" height="${H - T - B}" rx="3" class="st-track"/>
      ${it.rec ? `<rect x="${bx}" y="${H - B - h}" width="${bw - 8}" height="${h}" rx="3" class="st-bar" style="--i:${i}"><title>${tip}</title></rect>` : ''}
      <text x="${bx + (bw - 8) / 2}" y="${H - 7}" text-anchor="middle" class="st-axis">${it.label}</text></g>`
  }).join('')
  const grid = [0, 50, 100].map((v) => `<text x="${L - 6}" y="${H - B - ((H - T - B) * v) / 100 + 4}" class="st-axis" text-anchor="end">${v}%</text>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg" role="img" aria-label="Accuracy per day">${grid}${bars}</svg>`
}

function modeBars(modes) {
  const entries = Object.entries(modes)
  if (!entries.length) return '<p class="st-empty">No runs yet.</p>'
  const max = Math.max(...entries.map(([, m]) => m.sentences))
  return entries.map(([id, m], i) => `<div class="st-row">
      <span class="st-row-label">${MODE_LABELS[id] || id}</span>
      <span class="st-meter"><span style="--w:${(m.sentences / max).toFixed(3)};--i:${i}"></span></span>
      <span class="st-row-val">${m.sentences} · ${pct(m.correct, m.sentences)}%${m.wpmN ? ` · ${Math.round(m.wpmSum / m.wpmN)} wpm` : ''}</span></div>`).join('')
}

function heatmap(days) {
  const weeks = 14, cell = 14, gap = 3
  const today = new Date()
  const start = new Date(today)
  start.setDate(start.getDate() - ((weeks - 1) * 7 + today.getDay()))
  const level = (n) => (n >= 30 ? 4 : n >= 15 ? 3 : n >= 5 ? 2 : n >= 1 ? 1 : 0)
  let out = ''
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const date = new Date(start)
      date.setDate(start.getDate() + w * 7 + d)
      if (date > today) continue
      const rec = days.get(dayKey(date))
      out += `<rect x="${w * (cell + gap)}" y="${d * (cell + gap)}" width="${cell}" height="${cell}" rx="3" class="st-cell l${level(rec?.sentences || 0)}" style="--i:${w}"><title>${dayKey(date)}: ${rec?.sentences || 0} sentences</title></rect>`
    }
  }
  const W = weeks * (cell + gap), H = 7 * (cell + gap)
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg st-heat" role="img" aria-label="Activity">${out}</svg>`
}

function weakList(items, kind) {
  if (!items.length) return '<p class="st-empty">Nothing yet. Mistakes will show up here.</p>'
  const score = (i) => (i.mistakes || 0) + 2 * (i.wrong || 0)
  const max = Math.max(...items.map(score))
  return items.map((it, i) => {
    let sub = it.kana || ''
    const info = getCachedMeaning(it)
    if (kind === 'kanji' && info) sub = [info.on?.slice(0, 2).join('、'), info.kun?.slice(0, 2).join('、')].filter(Boolean).join(' / ')
    return `<div class="st-weak">
      <span class="st-weak-text">${esc(it.text)}</span>
      <span class="st-weak-mid"><span class="st-weak-sub">${esc(sub)}</span>
        <span class="st-meter bad"><span style="--w:${(score(it) / max).toFixed(3)};--i:${i}"></span></span></span>
      <span class="st-row-val">${it.mistakes || 0} miss · ${it.seen}× seen</span></div>`
  }).join('')
}

// AI PROMPT

export function buildAIPrompt() {
  const s = computeStats()
  const recent = s.sessions.slice(-12).map((r) => ({
    date: new Date(r.t).toISOString().slice(0, 10), mode: r.mode, sentences: r.sentences,
    accuracy: `${pct(r.correct, r.sentences)}%`, wpm: r.wpm, seconds: r.seconds, bestStreak: r.bestStreak,
  }))
  const daily = [...s.days.entries()].slice(-14).map(([date, d]) => ({ date, sentences: d.sentences, accuracy: `${pct(d.correct, d.sentences)}%` }))
  const word = (i) => {
    const info = getCachedMeaning(i)
    return { word: i.text, reading: i.kana, meaning: info?.meanings?.[0] || undefined, mistakes: i.mistakes || 0, wrongSentences: i.wrong || 0, timesSeen: i.seen }
  }
  const kanji = (i) => {
    const info = getCachedMeaning(i)
    return { kanji: i.text, onyomi: info?.on, kunyomi: info?.kun, meaning: info?.meanings?.slice(0, 2), mistakes: i.mistakes || 0, wrongSentences: i.wrong || 0, timesSeen: i.seen }
  }
  const data = {
    summary: {
      runs: s.sessions.length, sentencesTyped: s.total.sentences,
      overallAccuracy: `${pct(s.total.correct, s.total.sentences)}%`,
      averageWpm: s.avgWpm, bestWpm: s.bestWpm, practiceTime: formatTime(s.total.seconds),
      practiceDays: s.days.size, currentDayStreak: s.dayStreak,
      wordsSeen: s.vocabCounts.words, kanjiSeen: s.vocabCounts.kanji,
    },
    byMode: Object.fromEntries(Object.entries(s.modes).map(([k, m]) => [k, {
      runs: m.sessions, sentences: m.sentences, accuracy: `${pct(m.correct, m.sentences)}%`, averageWpm: m.wpmN ? Math.round(m.wpmSum / m.wpmN) : null,
    }])),
    last14Days: daily, recentRuns: recent,
    weakestWords: s.weakWords.map(word), weakestKanji: s.weakKanji.map(kanji),
  }
  return `You are an experienced Japanese language and typing coach. Below are my statistics from Taipingu, a game where I type Japanese sentences using romaji, which are converted to kana and kanji. Wpm is words per minute, "mistakes" are wrong keystrokes, and "wrongSentences" are sentences I failed. The "modes" are: classic (endless sentences), weakness (sentences picked from my mistakes), speed (timed challenge) and reverse (translate English into Japanese from memory).

Please analyse my data and reply with:
1. A short assessment of my level, my speed and accuracy trends, and how consistent my practice is.
2. A diagnosis of my weak spots. Look for patterns, not just single words: similar-looking kanji, particular readings (onyomi vs kunyomi), small っ, long vowels, ん before vowels, katakana, and so on.
3. A concrete 7-day training plan (10-15 minutes a day) saying which Taipingu modes and settings to use each day (furigana, hint, mistakes allowed, timer).
4. Targeted exercises or memory tricks for my five worst words and kanji.
5. One or two measurable goals for next week.
If the data is too thin to say something reliably, say so and ask me up to three questions.

My data (JSON):
\`\`\`json
${JSON.stringify(data, null, 2)}
\`\`\``
}

async function copyPrompt() {
  const text = buildAIPrompt()
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.cssText = 'position:fixed;opacity:0'
    document.body.append(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
  toast('Prompt copied: paste it into any AI chat')
}

// PAGE

function countUp(root) {
  for (const el of root.querySelectorAll('[data-count]')) {
    const target = Number(el.dataset.count)
    const suffix = el.dataset.suffix || ''
    const start = performance.now()
    const tick = (now) => {
      const p = Math.min(1, (now - start) / 900)
      el.textContent = Math.round(target * (1 - (1 - p) ** 3)) + suffix
      if (p < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
}

function card(label, value, suffix = '', raw = null) {
  return `<div class="st-card"><span class="st-card-label">${label}</span>
    <span class="st-card-value" ${raw === null ? `data-count="${value}" data-suffix="${suffix}"` : ''}>${raw ?? '0'}</span></div>`
}

export function refreshStatsPage() {
  const root = $('statsRoot')
  const s = computeStats()
  const empty = !s.sessions.length
  root.innerHTML = `
    <div class="vocab-head">
      <h1 class="view-title">Statistics</h1>
      <span class="muted">${s.sessions.length} run${s.sessions.length === 1 ? '' : 's'} saved</span>
      <span class="spacer"></span>
      <button class="btn" id="stCopy" title="Copies a prompt that contains your stats. Paste it into an AI chat to get an analysis and a training plan.">Copy AI prompt</button>
      <button class="btn" id="stBack">Back</button>
    </div>
    <div class="st-cards">
      ${card('Sentences', s.total.sentences)}
      ${card('Accuracy', pct(s.total.correct, s.total.sentences), '%')}
      ${card('Avg speed', s.avgWpm, ' wpm')}
      ${card('Best speed', s.bestWpm, ' wpm')}
      ${card('Practice time', 0, '', formatTime(s.total.seconds))}
      ${card('Day streak', s.dayStreak, s.dayStreak === 1 ? ' day' : ' days')}
    </div>
    ${empty ? '<p class="st-empty big">No runs saved yet. Finish a run (or leave one after a few sentences) and your stats will appear here.</p>' : ''}
    <div class="st-grid-2">
      <section class="st-panel"><h3>Speed per run <small>last 30</small></h3>${speedChart(s.sessions)}</section>
      <section class="st-panel"><h3>Accuracy per day <small>last 14 days</small></h3>${accuracyChart(s.days)}</section>
      <section class="st-panel"><h3>Modes <small>sentences · accuracy · speed</small></h3>${modeBars(s.modes)}</section>
      <section class="st-panel"><h3>Activity <small>last 14 weeks</small></h3>${heatmap(s.days)}</section>
      <section class="st-panel"><h3>Weakest words</h3>${weakList(s.weakWords, 'word')}</section>
      <section class="st-panel"><h3>Weakest kanji</h3>${weakList(s.weakKanji, 'kanji')}</section>
    </div>
    <div class="vocab-foot"><span class="spacer"></span>
      <button class="btn danger small" id="stClear">Clear stats history</button></div>`
  countUp(root)
}

export function initStatsPage({ onBack: back, showToast }) {
  onBack = back
  toast = showToast
  $('statsRoot').addEventListener('click', (e) => {
    const id = e.target.closest('button')?.id
    if (id === 'stBack') onBack()
    else if (id === 'stCopy') copyPrompt()
    else if (id === 'stClear' && confirm('Delete all saved run statistics? Vocabulary is kept.')) {
      store.clearSessions()
      refreshStatsPage()
    }
  })
}
