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

const WEEKDAY_NAMES = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' })) // Mon..Sun
const mondayIndex = (d) => (d.getDay() + 6) % 7
const weekStart = (t) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - mondayIndex(d))
  return d
}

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
  const bestRunStreak = sessions.reduce((m, s) => Math.max(m, s.bestStreak || 0), 0)

  /** @type {Map<string, {sentences: number, correct: number, seconds: number}>} */
  const days = new Map()
  const byHour = Array(24).fill(0)
  const byWeekday = Array(7).fill(0)
  for (const s of sessions) {
    const k = dayKey(s.t)
    const d = days.get(k) || { sentences: 0, correct: 0, seconds: 0 }
    d.sentences += s.sentences
    d.correct += s.correct
    d.seconds += s.seconds
    days.set(k, d)
    const when = new Date(s.t)
    byHour[when.getHours()] += s.sentences
    byWeekday[mondayIndex(when)] += s.sentences
  }
  // consecutive-day streak ending today (or yesterday)
  let dayStreak = 0
  const cursor = new Date()
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1)
  while (days.has(dayKey(cursor))) {
    dayStreak++
    cursor.setDate(cursor.getDate() - 1)
  }
  // longest streak ever
  let longestStreak = 0
  let run = 0
  let prev = null
  for (const k of [...days.keys()].sort()) {
    const d = new Date(`${k}T00:00:00`)
    run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1
    longestStreak = Math.max(longestStreak, run)
    prev = d
  }
  let bestDay = null
  for (const [date, d] of days) if (!bestDay || d.sentences > bestDay.sentences) bestDay = { date, ...d }

  const weeks = new Map() // week-start key -> {seconds, sentences}
  for (const s of sessions) {
    const k = dayKey(weekStart(s.t))
    const w = weeks.get(k) || { seconds: 0, sentences: 0 }
    w.seconds += s.seconds
    w.sentences += s.sentences
    weeks.set(k, w)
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

  const health = { mastered: 0, learning: 0, shaky: 0, weak: 0 }
  for (const i of vocab) {
    const w = store.weaknessOf(i)
    if (w >= 1) health.weak++
    else if (w > 0) health.shaky++
    else if (i.seen >= 3) health.mastered++
    else health.learning++
  }

  return {
    sessions, total, avgWpm, bestWpm, bestRunStreak, days, dayStreak, longestStreak, bestDay, weeks, byHour, byWeekday,
    modes, weakWords, weakKanji, vocab, health, vocabCounts: store.vocabCounts(),
  }
}

function formatTime(seconds) {
  if (seconds < 60) return `${seconds}s`
  const m = Math.round(seconds / 60)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

// CHARTS (plain SVG, animated with CSS)

const niceCeil = (m) => {
  if (m <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(m))
  const f = m / p
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => f <= n + 1e-9) ?? 10) * p
}
const fmtTick = (v) => String(Number(v.toFixed(1)))
const shortDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const lastDays = (n) => {
  const d = new Date()
  d.setDate(d.getDate() - (n - 1))
  return [...Array(n)].map(() => {
    const out = new Date(d)
    d.setDate(d.getDate() + 1)
    return out
  })
}
const legend = (items) =>
  `<div class="st-legend">${items.map(([label, color]) => `<span><i style="--c:${color}"></i>${label}</span>`).join('')}</div>`

/** Smooth-free polyline + closed area for a series */
function linePaths(vals, x, y, baseY) {
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  const area = `${line} L${x(vals.length - 1).toFixed(1)} ${baseY} L${x(0).toFixed(1)} ${baseY} Z`
  return { line, area }
}

/** Generic animated bar chart. items: [{label, value, tip}] */
function barChart(items, { W = 600, H = 200, labelEvery = 1, aria = 'Chart', empty = 'No data yet.' } = {}) {
  if (!items.some((i) => i.value > 0)) return `<p class="st-empty">${empty}</p>`
  const L = 34, R = 6, T = 12, B = 24
  const top = niceCeil(Math.max(...items.map((i) => i.value)))
  const slot = (W - L - R) / items.length
  const gap = Math.min(8, slot * 0.25)
  const bw = slot - gap
  const y = (v) => T + (1 - v / top) * (H - T - B)
  const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(top * f)}" y2="${y(top * f)}" class="st-grid"/><text x="${L - 6}" y="${y(top * f) + 4}" class="st-axis" text-anchor="end">${fmtTick(top * f)}</text>`).join('')
  const bars = items.map((it, i) => {
    const bx = L + i * slot + gap / 2
    const h = H - B - y(it.value)
    return `<g><rect x="${bx}" y="${T}" width="${bw}" height="${H - T - B}" rx="3" class="st-track"/>
      ${it.value > 0 ? `<rect x="${bx}" y="${y(it.value)}" width="${bw}" height="${h}" rx="3" class="st-bar" style="--i:${i}"/>` : ''}
      ${i % labelEvery === 0 ? `<text x="${bx + bw / 2}" y="${H - 7}" text-anchor="middle" class="st-axis">${esc(it.label)}</text>` : ''}
      <title>${esc(it.tip)}</title></g>`
  }).join('')
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg" role="img" aria-label="${aria}">${grid}${bars}</svg>`
}

function speedChart(sessions) {
  const pts = sessions.filter((s) => s.wpm > 0).slice(-50)
  if (!pts.length) return '<p class="st-empty">Play a few runs to see your speed trend.</p>'
  const W = 1000, H = 230, L = 40, R = 12, T = 14, B = 26
  const max = Math.max(20, Math.ceil(Math.max(...pts.map((p) => p.wpm)) / 20) * 20)
  const x = (i) => L + (pts.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (pts.length - 1))
  const y = (v) => T + (1 - v / max) * (H - T - B)
  const { line, area } = linePaths(pts.map((p) => p.wpm), x, y, H - B)
  const avg = pts.map((_, i) => {
    const win = pts.slice(Math.max(0, i - 4), i + 1)
    return win.reduce((a, p) => a + p.wpm, 0) / win.length
  })
  const trend = linePaths(avg, x, y, H - B).line
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const v = Math.round(max * f)
    return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="st-grid"/><text x="${L - 8}" y="${y(v) + 4}" class="st-axis" text-anchor="end">${v}</text>`
  }).join('')
  const bestIdx = pts.reduce((b, p, i) => (p.wpm > pts[b].wpm ? i : b), 0)
  const dots = pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.wpm).toFixed(1)}" r="${i === bestIdx ? 5 : 3.5}" class="st-dot${i === bestIdx ? ' best' : ''}" style="--i:${i}"><title>${p.wpm} wpm · ${MODE_LABELS[p.mode] || p.mode} · ${new Date(p.t).toLocaleDateString()}</title></circle>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg" role="img" aria-label="Speed over recent runs">${grid}
    <path d="${area}" class="st-area"/><path d="${line}" pathLength="1" class="st-line"/>
    <path d="${trend}" pathLength="1" class="st-line trend"/>${dots}
    <text x="${L}" y="${H - 6}" class="st-axis">${shortDate(pts[0].t)}</text><text x="${W - R}" y="${H - 6}" class="st-axis" text-anchor="end">${shortDate(pts.at(-1).t)}</text></svg>
    ${legend([['Each run', 'var(--accent)'], ['5-run average', 'var(--ok)']])}`
}

function accuracyChart(days) {
  const W = 600, H = 200, L = 32, B = 24, T = 12
  const items = lastDays(14).map((d) => ({ label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), date: dayKey(d), rec: days.get(dayKey(d)) }))
  if (!items.some((i) => i.rec)) return '<p class="st-empty">No activity in the last 14 days.</p>'
  const bw = (W - L - 10) / items.length
  const bars = items.map((it, i) => {
    const bx = L + i * bw + 4
    const acc = it.rec ? pct(it.rec.correct, it.rec.sentences) : 0
    const h = ((H - T - B) * acc) / 100
    const tip = it.rec ? `${it.date}: ${acc}% of ${it.rec.sentences} sentences` : `${it.date}: no practice`
    return `<g><rect x="${bx}" y="${T}" width="${bw - 8}" height="${H - T - B}" rx="3" class="st-track"/>
      ${it.rec ? `<rect x="${bx}" y="${H - B - h}" width="${bw - 8}" height="${h}" rx="3" class="st-bar" style="--i:${i}"/>` : ''}
      <text x="${bx + (bw - 8) / 2}" y="${H - 7}" text-anchor="middle" class="st-axis">${it.label}</text><title>${tip}</title></g>`
  }).join('')
  const grid = [0, 50, 100].map((v) => `<text x="${L - 6}" y="${H - B - ((H - T - B) * v) / 100 + 4}" class="st-axis" text-anchor="end">${v}%</text>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg" role="img" aria-label="Accuracy per day">${grid}${bars}</svg>`
}

const volumeChart = (days) => barChart(
  lastDays(30).map((d) => ({ label: String(d.getDate()), value: days.get(dayKey(d))?.sentences || 0, tip: `${dayKey(d)}: ${days.get(dayKey(d))?.sentences || 0} sentences` })),
  { labelEvery: 2, aria: 'Sentences per day', empty: 'No activity in the last 30 days.' },
)

function weeklyTimeChart(weeks) {
  const first = weekStart(Date.now())
  first.setDate(first.getDate() - 11 * 7)
  const items = [...Array(12)].map((_, i) => {
    const d = new Date(first)
    d.setDate(d.getDate() + i * 7)
    const w = weeks.get(dayKey(d))
    return { label: shortDate(d), value: w ? Math.round(w.seconds / 60) : 0, tip: `Week of ${shortDate(d)}: ${formatTime(w?.seconds || 0)} · ${w?.sentences || 0} sentences` }
  })
  return barChart(items, { labelEvery: 2, aria: 'Practice minutes per week', empty: 'No practice in the last 12 weeks.' })
}

const hourChart = (byHour) => barChart(
  byHour.map((v, h) => ({ label: String(h), value: v, tip: `${h}:00 to ${h}:59: ${v} sentences` })),
  { labelEvery: 3, aria: 'Sentences by hour of day', empty: 'No runs yet.' },
)
const weekdayChart = (byWeekday) => barChart(
  byWeekday.map((v, i) => ({ label: WEEKDAY_NAMES[i], value: v, tip: `${WEEKDAY_NAMES[i]}: ${v} sentences` })),
  { aria: 'Sentences by weekday', empty: 'No runs yet.' },
)

function outcomeDonut(total) {
  if (!total.sentences) return '<p class="st-empty">No runs yet.</p>'
  const acc = pct(total.correct, total.sentences)
  const failed = total.sentences - total.correct
  return `<div class="st-donut-wrap">
    <svg viewBox="0 0 120 120" class="st-donut" role="img" aria-label="Correct vs failed sentences">
      <circle cx="60" cy="60" r="48" pathLength="100" class="st-donut-track"/>
      <circle cx="60" cy="60" r="48" pathLength="100" class="st-donut-arc" style="--v:${acc}" transform="rotate(-90 60 60)"/>
      <text x="60" y="58" text-anchor="middle" class="st-donut-big">${acc}%</text>
      <text x="60" y="76" text-anchor="middle" class="st-axis">correct</text>
    </svg>
    <div class="st-facts">
      <div><i style="--c:var(--accent)"></i><b>${total.correct}</b> sentences correct</div>
      <div><i style="--c:color-mix(in srgb, var(--text) 18%, var(--surface))"></i><b>${failed}</b> sentences failed</div>
      <div><i style="--c:var(--bad)"></i><b>${total.mistakes}</b> wrong keystrokes</div>
      <div class="muted"><b>${(total.mistakes / total.sentences).toFixed(2)}</b> mistakes per sentence</div>
    </div></div>`
}

function scatterChart(sessions) {
  const pts = sessions.filter((s) => s.wpm > 0 && s.sentences).slice(-100)
  if (pts.length < 2) return '<p class="st-empty">Needs at least two runs with a speed.</p>'
  const W = 600, H = 220, L = 36, R = 12, T = 12, B = 30
  const accs = pts.map((p) => pct(p.correct, p.sentences))
  const xMin = Math.min(90, Math.floor(Math.min(...accs) / 10) * 10)
  const yMax = Math.max(20, Math.ceil(Math.max(...pts.map((p) => p.wpm)) / 20) * 20)
  const x = (a) => L + ((a - xMin) / (100 - xMin)) * (W - L - R)
  const y = (v) => T + (1 - v / yMax) * (H - T - B)
  const gridY = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(yMax * f)}" y2="${y(yMax * f)}" class="st-grid"/><text x="${L - 6}" y="${y(yMax * f) + 4}" class="st-axis" text-anchor="end">${Math.round(yMax * f)}</text>`).join('')
  const ticks = [xMin, (xMin + 100) / 2, 100].map((v) => `<text x="${x(v)}" y="${H - 14}" class="st-axis" text-anchor="middle">${Math.round(v)}%</text>`).join('')
  const dots = pts.map((p, i) => `<circle cx="${x(accs[i]).toFixed(1)}" cy="${y(p.wpm).toFixed(1)}" r="4.5" class="st-dot soft" style="--i:${i % 20}"><title>${p.wpm} wpm · ${accs[i]}% · ${MODE_LABELS[p.mode] || p.mode} · ${new Date(p.t).toLocaleDateString()}</title></circle>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg" role="img" aria-label="Speed versus accuracy per run">${gridY}${ticks}${dots}
    <text x="${(L + W - R) / 2}" y="${H - 1}" class="st-axis" text-anchor="middle">accuracy per run</text></svg>`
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
  const weeks = 53, cell = 14, gap = 3, step = cell + gap, L = 30, T = 18
  const today = new Date()
  const start = new Date(today)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - ((weeks - 1) * 7 + today.getDay()))
  const level = (n) => (n >= 30 ? 4 : n >= 15 ? 3 : n >= 5 ? 2 : n >= 1 ? 1 : 0)
  let cells = '', months = '', lastMonth = -1, lastLabelW = -9
  let active = 0, sentences = 0
  for (let w = 0; w < weeks; w++) {
    const head = new Date(start)
    head.setDate(start.getDate() + w * 7)
    if (head.getMonth() !== lastMonth && w - lastLabelW >= 3) {
      months += `<text x="${L + w * step}" y="${T - 7}" class="st-axis">${head.toLocaleDateString(undefined, { month: 'short' })}</text>`
      lastLabelW = w
    }
    lastMonth = head.getMonth()
    for (let d = 0; d < 7; d++) {
      const date = new Date(start)
      date.setDate(start.getDate() + w * 7 + d)
      if (date > today) continue
      const n = days.get(dayKey(date))?.sentences || 0
      if (n) { active++; sentences += n }
      cells += `<rect x="${L + w * step}" y="${T + d * step}" width="${cell}" height="${cell}" rx="3" class="st-cell l${level(n)}" style="--i:${w}"><title>${dayKey(date)}: ${n} sentence${n === 1 ? '' : 's'}</title></rect>`
    }
  }
  const dayLabels = [1, 3, 5].map((d) => `<text x="0" y="${T + d * step + cell - 3}" class="st-axis">${new Date(2023, 0, 1 + d).toLocaleDateString(undefined, { weekday: 'short' })}</text>`).join('')
  const W = L + weeks * step - gap, H = T + 7 * step - gap
  const svg = `<div class="st-scroll"><svg viewBox="0 0 ${W} ${H}" class="st-svg st-heat" role="img" aria-label="Activity over the last year">${months}${dayLabels}${cells}</svg></div>
    <div class="st-legend heat"><span class="muted">${active} active day${active === 1 ? '' : 's'} · ${sentences} sentences</span><span class="spacer"></span>
      <span class="muted">Less</span>${[0, 1, 2, 3, 4].map((l) => `<svg viewBox="0 0 14 14" width="14" height="14"><rect width="14" height="14" rx="3" class="st-cell l${l}" style="animation:none"/></svg>`).join('')}<span class="muted">More</span></div>`
  return { svg, active, sentences }
}

function vocabGrowthChart(vocab) {
  const items = vocab.filter((i) => i.first)
  if (!items.length) return '<p class="st-empty">Your vocabulary will grow here as you play.</p>'
  const earliest = Math.min(...items.map((i) => i.first))
  const span = Math.min(90, Math.max(2, Math.ceil((Date.now() - earliest) / 864e5) + 1))
  const days = lastDays(span)
  const count = (type, upTo) => items.filter((i) => i.type === type && dayKey(i.first) <= upTo).length
  const words = days.map((d) => count('word', dayKey(d)))
  const kanji = days.map((d) => count('kanji', dayKey(d)))
  const W = 1000, H = 240, L = 40, R = 46, T = 14, B = 26
  const max = niceCeil(Math.max(...words, ...kanji, 1))
  const x = (i) => L + (i * (W - L - R)) / (days.length - 1)
  const y = (v) => T + (1 - v / max) * (H - T - B)
  const w = linePaths(words, x, y, H - B), k = linePaths(kanji, x, y, H - B)
  const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}" class="st-grid"/><text x="${L - 8}" y="${y(max * f) + 4}" class="st-axis" text-anchor="end">${fmtTick(max * f)}</text>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg" role="img" aria-label="Vocabulary growth">${grid}
    <path d="${w.area}" class="st-area"/><path d="${w.line}" pathLength="1" class="st-line"/>
    <path d="${k.line}" pathLength="1" class="st-line trend"/>
    <text x="${W - R + 6}" y="${y(words.at(-1)) + 4}" class="st-axis">${words.at(-1)}</text>
    <text x="${W - R + 6}" y="${y(kanji.at(-1)) + (words.at(-1) === kanji.at(-1) ? 16 : 4)}" class="st-axis">${kanji.at(-1)}</text>
    <text x="${L}" y="${H - 6}" class="st-axis">${shortDate(days[0])}</text><text x="${W - R}" y="${H - 6}" class="st-axis" text-anchor="end">today</text></svg>
    ${legend([['Words', 'var(--accent)'], ['Kanji', 'var(--ok)']])}`
}

function healthBar(h) {
  const total = h.mastered + h.learning + h.shaky + h.weak
  if (!total) return '<p class="st-empty">No vocabulary yet.</p>'
  const parts = [
    ['Solid', 'var(--ok)', h.mastered, 'seen 3+ times, no recent trouble'],
    ['New', 'var(--panel-2)', h.learning, 'seen fewer than 3 times'],
    ['Shaky', 'color-mix(in srgb, var(--bad) 45%, var(--surface))', h.shaky, 'occasional mistakes'],
    ['Weak', 'var(--bad)', h.weak, 'frequent mistakes'],
  ]
  return `<div class="st-stack">${parts.map(([label, c, n], i) => n ? `<span style="--c:${c};--n:${n};--i:${i}" title="${label}: ${n}"></span>` : '').join('')}</div>
    <div class="st-health">${parts.map(([label, c, n, sub]) => `<div><i style="--c:${c}"></i><b>${n}</b> ${label} <small>${pct(n, total)}% · ${sub}</small></div>`).join('')}</div>`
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
      practiceDays: s.days.size, currentDayStreak: s.dayStreak, longestDayStreak: s.longestStreak,
      bestStreakInOneRun: s.bestRunStreak, mistakesPerSentence: s.total.sentences ? +(s.total.mistakes / s.total.sentences).toFixed(2) : 0,
      wordsSeen: s.vocabCounts.words, kanjiSeen: s.vocabCounts.kanji,
      vocabularyHealth: s.health,
      busiestHour: s.byHour.some(Boolean) ? `${s.byHour.indexOf(Math.max(...s.byHour))}:00` : null,
      busiestWeekday: s.byWeekday.some(Boolean) ? WEEKDAY_NAMES[s.byWeekday.indexOf(Math.max(...s.byWeekday))] : null,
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

function card(label, value, suffix = '', raw = null, n = 0) {
  return `<div class="st-card" style="--n:${n}"><span class="st-card-label">${label}</span>
    <span class="st-card-value" ${raw === null ? `data-count="${value}" data-suffix="${suffix}"` : ''}>${raw ?? '0'}</span></div>`
}

const panel = (title, sub, body, wide = false) =>
  `<section class="st-panel${wide ? ' st-wide' : ''}"><h3>${title}${sub ? ` <small>${sub}</small>` : ''}</h3>${body}</section>`

export function refreshStatsPage() {
  const root = $('statsRoot')
  const s = computeStats()
  const empty = !s.sessions.length
  const heat = heatmap(s.days)
  const cards = [
    ['Runs', s.sessions.length],
    ['Sentences', s.total.sentences],
    ['Accuracy', pct(s.total.correct, s.total.sentences), '%'],
    ['Avg speed', s.avgWpm, ' wpm'],
    ['Best speed', s.bestWpm, ' wpm'],
    ['Practice time', 0, '', formatTime(s.total.seconds)],
    ['Day streak', s.dayStreak, s.dayStreak === 1 ? ' day' : ' days'],
    ['Longest streak', s.longestStreak, s.longestStreak === 1 ? ' day' : ' days'],
    ['Active days', s.days.size],
    ['Best run streak', s.bestRunStreak],
    ['Words seen', s.vocabCounts.words],
    ['Kanji seen', s.vocabCounts.kanji],
  ]
  root.innerHTML = `
    <div class="vocab-head">
      <h1 class="view-title">Statistics</h1>
      <span class="muted">${s.sessions.length} run${s.sessions.length === 1 ? '' : 's'} saved</span>
      <span class="spacer"></span>
      <button class="btn" id="stCopy" title="Copies a prompt that contains your stats. Paste it into an AI chat to get an analysis and a training plan.">Copy AI prompt</button>
      <button class="btn" id="stBack">Back</button>
    </div>
    <div class="st-cards">${cards.map(([l, v, suf, raw], i) => card(l, v, suf, raw ?? null, i)).join('')}</div>
    ${empty ? '<p class="st-empty big">No runs saved yet. Finish a run (or leave one after a few sentences) and your stats will appear here.</p>' : ''}
    <div class="st-grid-2">
      ${panel('Speed per run', 'last 50 runs · with 5-run average', speedChart(s.sessions), true)}
      ${panel('Activity', 'last 12 months', heat.svg, true)}
      ${panel('Accuracy per day', 'last 14 days', accuracyChart(s.days))}
      ${panel('Sentences per day', 'last 30 days', volumeChart(s.days))}
      ${panel('Practice time per week', 'minutes · last 12 weeks', weeklyTimeChart(s.weeks))}
      ${panel('Results', 'all runs', outcomeDonut(s.total))}
      ${panel('When you practise', 'sentences by hour', hourChart(s.byHour))}
      ${panel('Busiest weekdays', 'sentences', weekdayChart(s.byWeekday))}
      ${panel('Speed vs accuracy', 'each dot is a run', scatterChart(s.sessions))}
      ${panel('Modes', 'sentences · accuracy · speed', modeBars(s.modes))}
      ${panel('Vocabulary growth', 'words and kanji seen · last 90 days', vocabGrowthChart(s.vocab), true)}
      ${panel('Vocabulary health', `${s.vocab.length} items`, healthBar(s.health), true)}
      ${panel('Weakest words', '', weakList(s.weakWords, 'word'))}
      ${panel('Weakest kanji', '', weakList(s.weakKanji, 'kanji'))}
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
