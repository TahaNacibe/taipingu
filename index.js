import { Matcher } from './matcher.js'
import {
  getLanguages,
  makeSentenceProvider,
  makeWeaknessProvider,
} from './sentences/tatoeba/api.js'
import * as store from './store.js'
import { initLobby } from './lobby.js'
import { initStatsPage, refreshStatsPage } from './stats-page.js'
import {
  ACCENT_SWATCHES,
  applyTheme,
  COLOR_KEYS,
  COLOR_LABELS,
  oppositeThemeName,
  PRESETS,
  resolveColors,
  resolveThemeName,
} from './theme.js'
import { jishoUrl, lookupKanji, lookupWord } from './dict.js'
import {
  initVocabPage,
  refreshVocabPage,
  resetVocabSelection,
} from './vocab-page.js'

const $ = (id) => document.getElementById(id)

const MODES = {
  classic: { label: 'Classic' },
  weakness: { label: 'Weak spots' },
  speed: { label: 'Speed' },
  reverse: { label: 'Reverse' },
}

/** Speed challenge only uses sentences up to this many characters */
const SPEED_MAX_LENGTH = 24

// STATE

let settings = store.loadSettings()

const state = {
  view: 'menu', // 'menu' | 'game' | 'vocab'
  previousView: 'menu',
  mode: null,
  run: null,
  drawerOpen: false,
  summaryOpen: false,
}

/** @type {Matcher} */
let matcher
/** @type {ReturnType<import('./sentences/tatoeba/shared.mjs').parseSentenceObject>} */
let sentence
let wordByKey = new Map()
let sentenceState = null
let loadingNext = false
let advanceTimer = null

let provider = null
let providerSignature = ''

/** Whether furigana was visible at any point while typing this sentence */
let wasFuriganaRevealed = false

function newRun(mode) {
  return {
    mode,
    sentences: 0,
    correct: 0,
    wrong: 0,
    streak: 0,
    bestStreak: 0,
    mistakes: 0,
    wpmSum: 0,
    wpmCount: 0,
    elapsedMs: 0,
    totalSeconds: settings.speedSeconds,
    timeLeftMs: mode === 'speed' ? settings.speedSeconds * 1000 : null,
    struggles: new Map(),
    over: false,
    reason: null,
  }
}

// PROVIDER

function providerSettings() {
  const s = { ...settings }
  // Reverse mode needs a translation to show
  if (state.mode === 'reverse' && s.language === '') s.language = 'eng'
  return s
}

function ensureProvider() {
  const s = providerSettings()
  const signature = JSON.stringify([
    state.mode === 'weakness',
    s.language,
    s.audio,
    s.unknownReadings,
    s.unknownReadings === null ? 0 : s.knownReadings.length,
  ])
  if (!provider || signature !== providerSignature) {
    providerSignature = signature
    provider =
      state.mode === 'weakness'
        ? makeWeaknessProvider(s, store.getWeaknessWeights)
        : makeSentenceProvider(s)
  }
  return provider
}

// RUN FLOW

/** Save a run to the stats history (once) */
function recordRunOnce(run) {
  if (!run || run.recorded || !run.sentences) return
  run.recorded = true
  store.recordSession(run)
}

async function startRun(mode) {
  recordRunOnce(state.run) // a paused run that gets replaced still counts
  hideSummary()
  closeDrawer()
  clearTimeout(advanceTimer)
  stopAudio()
  state.mode = mode
  state.run = newRun(mode)
  provider = null
  sentence = null
  sentenceState = null
  clearStage()
  setView('game')
  renderSettings()
  renderStats()
  await nextSentence()
}

function resumeRun() {
  if (state.run && !state.run.over) setView('game')
}

function endRun(reason, missed = null, delay = 0) {
  const run = state.run
  if (!run || run.over) return
  run.over = true
  run.reason = reason
  clearTimeout(advanceTimer)
  stopAudio()
  store.flushVocab()
  recordRunOnce(run)
  renderTimer(true)

  let newBest = false
  if (run.mode === 'speed') {
    newBest = store.submitBest(`speed-${run.totalSeconds}`, run.correct)
  } else {
    newBest = store.submitBest(`streak-${run.mode}`, run.bestStreak)
  }
  setTimeout(() => showSummary(run, missed, newBest), delay)
}

function clearStage() {
  $('stage').classList.remove('judged', 'correct', 'wrong')
  $('sentenceContainer').classList.remove('revealed', 'complete')
  $('sentenceElement').innerHTML = ''
  $('promptElement').textContent = ''
  $('translationElement').textContent = ''
  $('triesElement').textContent = ''
  $('highlightElement').style.width = '0'
}

async function nextSentence() {
  if (loadingNext || !state.run || state.run.over) return
  clearTimeout(advanceTimer)
  loadingNext = true
  let next
  try {
    const p = ensureProvider()
    if (state.mode === 'speed') {
      for (let i = 0; i < 8; i++) {
        next = await p.next()
        if (!next || next.text.length <= SPEED_MAX_LENGTH) break
      }
    } else {
      next = await p.next()
    }
  } catch (error) {
    console.error(error)
    showToast('Could not load a sentence')
  } finally {
    loadingNext = false
  }
  if (!next) {
    showToast(
      'No sentences match your filters. Try changing "New kanji" or Voice in settings.',
      4000,
    )
    if (!sentence) setView('menu')
    return
  }
  setSentence(next)
}

function setSentence(value) {
  sentence = value
  wordByKey = new Map(store.getSentenceWords(sentence).map((w) => [w.key, w]))

  // The timer limit applies to every sentence (but not to the speed challenge,
  // which has one clock for the whole run)
  const perSentenceMs =
    settings.timerEnabled && state.mode !== 'speed'
      ? settings.timerSeconds * 1000
      : null
  sentenceState = {
    mistakes: 0,
    mistakeWords: {},
    mistakeKanji: {},
    judged: null,
    peeked: false,
    firstInputMS: null,
    timeLeftMs: perSentenceMs,
    timeTotalMs: perSentenceMs,
  }

  wasFuriganaRevealed = settings.furigana && state.mode !== 'reverse'
  if (settings.unknownReadings === 1 && settings.furigana) {
    // Only one new kanji per sentence: hide furigana so it is typed "blind"
    settings = { ...settings, furigana: false }
    store.saveSettings(settings)
    wasFuriganaRevealed = false
  }

  matcher = new Matcher(
    sentence.parts.map((part) => part.transcription || part.text).join(''),
  )
  window.matcher = matcher
  window.sentence = sentence

  clearStage()
  renderSettings()
  $('hintElement').animate([{ opacity: 0 }, {}], {
    duration: 300,
    easing: 'ease-in',
  })

  renderSentence()
  renderTranslation()
  renderTries()
  renderOriginLink()

  if (settings.audio && sentence.audio) {
    loadAudio()
    playAudio()
  }
}

function resetSentence() {
  if (!matcher || sentenceState?.judged) return
  matcher.reset()
  renderSentenceProgress()
  for (const el of document.querySelectorAll('#sentenceElement .error')) {
    el.classList.remove('error')
  }
}

// JUDGING

/**
 * End the current sentence: correct or incorrect, then wait for Enter.
 * @param {'complete'|'mistakes'|'skip'|'timeout'} reason
 */
function judge(reason) {
  const s = sentenceState
  const run = state.run
  if (!s || s.judged || !run) return

  const completed = reason === 'complete'
  const allowed = settings.allowedMistakes
  const withinLimit = allowed === null || s.mistakes <= allowed
  const correct = completed && withinLimit && !s.peeked
  s.judged = { correct, reason }

  const stage = $('stage')
  stage.classList.remove('correct', 'wrong')
  stage.classList.add('judged', correct ? 'correct' : 'wrong')

  let wpm = 0
  if (completed) {
    onCompleteSentence()
    const delayMins = Math.max(
      (Date.now() - (s.firstInputMS ?? Date.now())) / 60000,
      1 / 6000,
    )
    wpm = Math.round(matcher.keystrokes.length / 5 / delayMins)
    run.wpmSum += wpm
    run.wpmCount++
    showSpeed(wpm)
  } else {
    // Show the answer
    $('sentenceContainer').classList.add('revealed')
    $('highlightElement').style.width = `${$('sentenceElement').offsetWidth}px`
  }

  // Known readings: typing a sentence without furigana teaches you its kanji
  if (completed && !wasFuriganaRevealed) {
    let anyNew = false
    for (const reading of sentence.readings) {
      if (!settings.knownReadings.includes(reading)) {
        settings.knownReadings.push(reading)
        anyNew = true
      }
    }
    if (anyNew) store.saveSettings(settings)
  }

  store.recordSentence(sentence, {
    correct,
    mistakes: { words: s.mistakeWords, kanji: s.mistakeKanji },
    translation:
      sentence.translations?.eng ||
      sentence.translations?.[settings.language] ||
      '',
  })
  provider?.invalidate?.()
  updateVocabBadge()

  run.sentences++
  if (correct) {
    run.correct++
    run.streak++
    run.bestStreak = Math.max(run.bestStreak, run.streak)
  } else {
    run.wrong++
    run.streak = 0
  }

  if (reason === 'timeout') {
    endRun(
      'timeout',
      {
        text: sentence.text,
        translation:
          sentence.translations?.[providerSettings().language] ||
          sentence.translations?.eng ||
          '',
      },
      1100,
    )
  }

  renderBanner()
  renderTries()
  renderStats()

  if (reason !== 'timeout' && state.mode === 'speed') {
    advanceTimer = setTimeout(nextSentence, correct ? 350 : 900)
  }
}

function renderBanner() {
  const j = sentenceState.judged
  const s = sentenceState
  $('resultText').textContent = j.correct
    ? 'Correct'
    : j.reason === 'timeout'
    ? "Time's up"
    : 'Incorrect'

  let detail = ''
  if (j.correct) {
    detail = s.mistakes
      ? `${s.mistakes} mistake${s.mistakes === 1 ? '' : 's'}`
      : 'Perfect'
  } else if (j.reason === 'skip') detail = 'Skipped'
  else if (j.reason === 'timeout') detail = 'You ran out of time'
  else if (s.peeked) detail = 'You peeked'
  else detail = 'Too many mistakes'
  $('resultDetail').textContent = detail
  $('resultKey').hidden = state.mode === 'speed' || state.run.over
}

function onEnter() {
  if (!sentenceState || !state.run || state.run.over) return
  if (sentenceState.judged) nextSentence()
  else judge('skip')
}

// INPUT

function canType() {
  return isPlaying() && sentenceState && !sentenceState.judged
}

function onInputMistake() {
  const s = sentenceState
  s.mistakes++
  state.run.mistakes++

  const actives = document.querySelectorAll('#sentenceElement .active')
  for (const el of actives) el.classList.toggle('error', true)

  // Remember which word / kanji tripped the player up
  const ruby = actives[0]?.closest('ruby')
  if (ruby?.dataset.reading) {
    const key = ruby.dataset.reading
    s.mistakeWords[key] = (s.mistakeWords[key] || 0) + 1
    for (const ch of ruby.dataset.kanji || '') {
      if (store.isHan(ch)) s.mistakeKanji[ch] = (s.mistakeKanji[ch] || 0) + 1
    }
    const word = wordByKey.get(key)
    if (word) {
      const entry = state.run.struggles.get(key) || { ...word, n: 0 }
      entry.n++
      state.run.struggles.set(key, entry)
    }
  }

  const hint = $('hintElement')
  // Animate: scale down and turn red
  hint.animate(
    [
      { marginTop: '0', backgroundColor: 'var(--error)' },
      { marginTop: '0.06em', scale: '0.9', backgroundColor: 'var(--error)' },
      {},
    ],
    { duration: 300, easing: 'cubic-bezier(0.050, 0.445, 0.950, 0.550)' },
  )
  // Animate: shake
  hint.animate(
    [
      { marginLeft: '3px', rotate: '-20deg' },
      { marginLeft: '-3px', rotate: '15deg' },
      { marginLeft: '2px', rotate: '-10deg' },
      { marginLeft: '-1px', rotate: '5deg' },
    ],
    { duration: 200, easing: 'ease-in-out' },
  )

  renderTries()
  const allowed = settings.allowedMistakes
  if (allowed !== null && s.mistakes > allowed) judge('mistakes')
}

function onCompleteSentence() {
  // Hide then fade back in to hide transformation to ⏎ arrow
  $('hintElement').animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 100,
    easing: 'ease-in',
    delay: 50,
    fill: 'backwards',
  })
}

/** Animate the speed counter in the top bar (words per minute, 1 word = 5 keystrokes) */
function showSpeed(wpm) {
  const stat = $('speedStat')
  stat.classList.remove('idle')
  stat.style.setProperty('--wpm', wpm)
  for (const animation of stat.getAnimations()) animation.cancel()
  if (wpm < 1) return

  const frames = [0, 20, 40, 60, 80, 100, 120]
    .filter((x) => x <= wpm)
    .map((x, i) => ({
      offset: x / wpm,
      backgroundColor: `var(--wpm-${i}-background)`,
      color: `var(--wpm-${i}-text)`,
    }))
  frames[0]['--wpm'] = 0
  frames.push({ ...frames.at(-1), offset: 1, '--wpm': wpm })
  stat.animate(frames, {
    duration: 1000 + wpm * 10,
    fill: 'forwards',
    easing: 'cubic-bezier(.99,.92,.33,.96)',
  })
}

window.onInput = onInput
function onInput(key) {
  if (!canType() || matcher.completed) return

  const isFirstInput = matcher.keystrokes.length === 0

  if (!matcher.input(key)) {
    onInputMistake()
    return
  }

  renderSentenceProgress()

  if (isFirstInput) sentenceState.firstInputMS = Date.now()

  const hint = $('hintElement')
  // Animate: scale down
  hint.animate([{ scale: 0.9 }, {}], { duration: 100, easing: 'ease-out' })
  // Animate: bounce up
  hint.animate([{}, { marginTop: '-0.15em', scale: 1.15 }, { marginTop: '0' }], {
    duration: 200,
    easing: 'cubic-bezier(.43,.91,.41,.2)',
    composite: 'accumulate',
  })

  if (matcher.completed) judge('complete')
}

function peek() {
  if (!sentenceState || sentenceState.judged || sentenceState.peeked) return
  sentenceState.peeked = true
  wasFuriganaRevealed = true
  renderSettings()
  showToast('Peeking: this sentence will count as a miss')
}

// RENDER: SENTENCE

function renderSentence() {
  const sentenceElement = $('sentenceElement')
  sentenceElement.innerHTML = ''
  for (const part of sentence.parts) {
    function makeInputTarget(char) {
      const span = document.createElement('span')
      span.dataset.target = char
      span.textContent = char
      return span
    }

    if (part.transcription) {
      const ruby = document.createElement('ruby')
      ruby.dataset.reading = part.reading || ''
      ruby.dataset.kanji = part.text
      const partText = document.createElement('span')
      partText.classList.add('text')
      partText.textContent = part.text
      ruby.append(partText)
      const rt = document.createElement('rt')
      for (const character of part.transcription) {
        rt.append(makeInputTarget(character))
      }
      ruby.append(rt)
      sentenceElement.append(ruby)
    } else {
      const partText = makeInputTarget(part.text)
      partText.classList.add('text')
      sentenceElement.append(partText)
    }
  }
  refitSentence()
}

/** Scale the sentence so it fills the screen, then lay out furigana and hint */
function refitSentence() {
  if (!sentence || state.view !== 'game') return
  for (const rt of $('sentenceElement').querySelectorAll('rt')) {
    rt.style.removeProperty('--overlap-adjustment')
  }
  fitSentence()
  preventRubyOverlap()
  renderSentenceProgress()
}

/** The sentence is a single line: grow or shrink the font so it fits the stage */
function fitSentence() {
  const container = $('sentenceContainer')
  container.style.setProperty('--scale', 1)
  const natural = container.offsetWidth
  const available = $('stage').clientWidth - 64
  if (!natural || available <= 0) return
  const scale = Math.max(0.3, Math.min(1.7, available / natural))
  container.style.setProperty('--scale', scale)
}

/** Set classes, move hint, set highlight width */
function renderSentenceProgress() {
  const sentenceElement = $('sentenceElement')
  const sentenceContainer = $('sentenceContainer')
  const hintElement = $('hintElement')
  const highlightElement = $('highlightElement')
  const containerRect = sentenceContainer.getBoundingClientRect()

  sentenceContainer.classList.toggle('complete', matcher.completed)

  const targets = sentenceElement.querySelectorAll('[data-target]')
  for (let i = 0; i < targets.length; i++) {
    targets[i].classList.toggle('complete', i < matcher.japaneseIndex)
    targets[i].classList.toggle('active', i === matcher.japaneseIndex)
  }

  if (matcher.completed) {
    const last = sentenceElement.lastElementChild
    if (last) {
      const lastRect = last.getBoundingClientRect()
      hintElement.style.setProperty(
        '--hint-x',
        `${lastRect.right - containerRect.x - 10}px`,
      )
    }
    hintElement.dataset.letter = ''
  } else {
    hintElement.dataset.letter = matcher.hint
  }

  const activeTarget = sentenceElement.querySelector('.active')
  if (activeTarget) {
    const activeTargetRect = activeTarget.getBoundingClientRect()
    const x = activeTargetRect.x + activeTargetRect.width / 2

    hintElement.style.setProperty('--hint-x', `${x - containerRect.x}px`)

    let doesItNeedToBeHigher = false
    for (const rt of sentenceElement.querySelectorAll('rt')) {
      const rtRect = rt.getBoundingClientRect()
      if (rtRect.left < x + 10 && x - 10 < rtRect.right) {
        doesItNeedToBeHigher = true
      }
    }
    hintElement.classList.toggle('higher', doesItNeedToBeHigher)
  }

  if (sentenceState?.judged && !sentenceState.judged.correct) {
    highlightElement.style.width = `${sentenceElement.offsetWidth}px`
    return
  }

  const lastComplete = Array.from(
    sentenceElement.querySelectorAll(
      ':scope > .complete, ruby:has(.complete:last-child)',
    ),
  ).at(-1)
  if (lastComplete) {
    const width = lastComplete.offsetLeft + lastComplete.offsetWidth
    highlightElement.style.width = `${width}px`
  } else {
    highlightElement.style.width = '0'
  }
}

/** Push ruby "rt" elements apart until there is no overlap */
function preventRubyOverlap() {
  const elements = Array.from($('sentenceElement').querySelectorAll('rt')).map(
    (element) => {
      const rect = element.getBoundingClientRect()
      return { element, width: rect.width, startX: rect.x, x: rect.x }
    },
  )
  let iterationCount = 0
  const maxIterations = 500
  let doesOverlap = true
  while (doesOverlap && iterationCount++ < maxIterations) {
    doesOverlap = false

    for (let i = 0; i < elements.length - 1; i++) {
      const a = elements[i]
      const b = elements[i + 1]

      const aRight = a.x + a.width
      const bLeft = b.x

      if (aRight > bLeft) {
        doesOverlap = true
        const overlapAmount = aRight - bLeft
        a.x -= overlapAmount / 2
        b.x += overlapAmount / 2
      }
    }
  }

  for (const element of elements) {
    element.element.style.setProperty(
      '--overlap-adjustment',
      `${element.x - element.startX}px`,
    )
  }
}

let resizeTimer
addEventListener('resize', () => {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(refitSentence, 80)
})

function renderOriginLink() {
  const link = $('sentenceOriginLink')
  if (sentence.id) {
    link.href = `https://tatoeba.org/en/sentences/show/${sentence.id}`
    $('sentenceIdElement').textContent = sentence.id
    link.classList.remove('hidden')
  } else {
    link.classList.add('hidden')
  }
}

function renderTries() {
  const el = $('triesElement')
  const allowed = settings.allowedMistakes
  if (!sentenceState || allowed === null) {
    el.textContent = ''
    el.classList.remove('low')
    return
  }
  el.textContent =
    allowed === 0
      ? 'No mistakes allowed'
      : `Mistakes ${Math.min(sentenceState.mistakes, allowed + 1)} / ${allowed}`
  el.classList.toggle('low', sentenceState.mistakes >= allowed)
}

// TRANSLATION

const languagesPromise = getLanguages()

async function getLanguageName(lang) {
  const languages = await languagesPromise
  return languages.find((l) => l.lang === lang)?.name ?? '?'
}

languagesPromise.then((languages) => {
  const select = $('languageSelect')
  for (const { lang, name } of [...languages].sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const option = document.createElement('option')
    option.value = lang
    option.label = name
    select.append(option)
  }
  select.value = settings.language
})

async function renderTranslation() {
  if (!sentence) return
  const reverse = state.mode === 'reverse'
  const language = reverse ? providerSettings().language : settings.language

  if (reverse) {
    $('promptElement').textContent = sentence.translations[language] ?? '…'
    $('translationElement').textContent = ''
    return
  }
  $('promptElement').textContent = ''
  if (language === '') {
    $('translationElement').textContent = ''
    return
  }
  $('translationElement').textContent =
    sentence.translations[language] ??
    `${await getLanguageName(language)} translation will go here.`
}

// HOVER DICTIONARY

const tip = $('lookupTip')
let tipShowTimer
let tipHideTimer
let tipFor = null

const escapeHTML = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

function isRubyRevealed(ruby) {
  if (state.mode !== 'reverse') return true
  if (sentenceState?.judged || sentenceState?.peeked) return true
  const last = ruby.querySelector('rt')?.lastElementChild
  return !!last?.classList.contains('complete')
}

function hideTip() {
  clearTimeout(tipShowTimer)
  tip.hidden = true
  tipFor = null
}
function scheduleHideTip() {
  clearTimeout(tipShowTimer)
  clearTimeout(tipHideTimer)
  tipHideTimer = setTimeout(hideTip, 200)
}

function positionTip(anchor) {
  const rect = anchor.getBoundingClientRect()
  const tipRect = tip.getBoundingClientRect()
  let left = rect.left + rect.width / 2 - tipRect.width / 2
  left = Math.max(12, Math.min(left, innerWidth - tipRect.width - 12))
  let top = rect.bottom + 16
  if (top + tipRect.height > innerHeight - 12) {
    top = Math.max(12, rect.top - tipRect.height - 16)
  }
  tip.style.left = `${left}px`
  tip.style.top = `${top}px`
}

async function showTip(ruby) {
  const word = wordByKey.get(ruby.dataset.reading)
  if (!word) return
  tipFor = ruby
  const chars = [...new Set([...(ruby.dataset.kanji || '')].filter(store.isHan))]

  const render = (wordInfo, kanjiInfos, loading) => {
    const wordMeaning = loading
      ? '<span class="tip-loading">Looking up…</span>'
      : wordInfo === null
      ? '<span class="tip-loading">Could not reach the dictionary (offline?)</span>'
      : wordInfo.meanings.length
      ? wordInfo.meanings.map(escapeHTML).join('<br>')
      : '<span class="tip-loading">No dictionary entry found</span>'
    const kanjiLines = chars
      .slice(0, 3)
      .map((ch, i) => {
        const info = kanjiInfos[i]
        if (!info) return ''
        const readings = [
          info.on.length ? `On: ${info.on.join('、')}` : '',
          info.kun.length ? `Kun: ${info.kun.join('、')}` : '',
        ]
          .filter(Boolean)
          .join(' · ')
        return `<div class="tip-kanji"><b>${escapeHTML(ch)}</b>${escapeHTML(
          info.meanings.slice(0, 4).join(', '),
        )}${readings ? `<br><small>${escapeHTML(readings)}</small>` : ''}</div>`
      })
      .join('')
    tip.innerHTML = `<div class="tip-word">${escapeHTML(
      word.text,
    )}<span class="tip-kana">${escapeHTML(word.kana)}</span></div>
      <div class="tip-meaning">${wordMeaning}</div>${kanjiLines}
      <a class="tip-link" href="${jishoUrl(
        word.text,
      )}" target="_blank" rel="noopener">Open in Jisho</a>`
    positionTip(ruby)
  }

  tip.hidden = false
  render(undefined, [], true)

  const [wordInfo, ...kanjiInfos] = await Promise.all([
    lookupWord(word.text, word.kana),
    ...chars.slice(0, 3).map(lookupKanji),
  ])
  if (tipFor !== ruby) return
  render(wordInfo, kanjiInfos, false)
}

$('sentenceElement').addEventListener('mouseover', (e) => {
  if (!settings.hoverLookup) return
  const ruby = e.target.closest?.('ruby')
  if (!ruby || ruby === tipFor || !isRubyRevealed(ruby)) return
  clearTimeout(tipHideTimer)
  clearTimeout(tipShowTimer)
  tipShowTimer = setTimeout(() => showTip(ruby), 180)
})
$('sentenceElement').addEventListener('mouseout', (e) => {
  const to = e.relatedTarget
  if (to && (tip.contains(to) || e.target.closest('ruby')?.contains(to))) return
  scheduleHideTip()
})
tip.addEventListener('mouseenter', () => clearTimeout(tipHideTimer))
tip.addEventListener('mouseleave', scheduleHideTip)

// AUDIO

const audioElement = document.createElement('audio')

audioElement.addEventListener('play', () => {
  if (sentence?.audio?.author) showToast(`Voice: ${sentence.audio.author}`, 2500)
})

function loadAudio() {
  audioElement.innerHTML = ''
  for (const url of sentence.audio.sources) {
    const sourceElement = document.createElement('source')
    sourceElement.src = url
    audioElement.append(sourceElement)
  }
  audioElement.load()
}

function playAudio() {
  if (sentence?.audio) {
    audioElement.currentTime = 0
    audioElement.play().catch(() => {})
  } else showToast('No audio for this sentence')
}

function stopAudio() {
  audioElement.pause()
}

function enableAudio() {
  if (state.view !== 'game' || !sentence) return
  if (sentence.audio) {
    loadAudio()
    playAudio()
  } else {
    // Load a sentence that has a recording
    nextSentence()
  }
}

// SETTINGS

function updateSettings(patch) {
  const prev = settings
  settings = { ...settings, ...patch }
  store.saveSettings(settings)

  if (patch.furigana === true) wasFuriganaRevealed = true
  renderSettings()

  if (patch.audio === true && !prev.audio) enableAudio()
  if (patch.audio === false) stopAudio()

  const inGame = state.view === 'game' && sentence
  if ('language' in patch && patch.language !== prev.language && inGame) {
    if (state.mode === 'reverse') nextSentence()
    else renderTranslation()
  }
  if (
    'unknownReadings' in patch &&
    patch.unknownReadings !== null &&
    inGame &&
    sentence.readings.filter((r) => !settings.knownReadings.includes(r))
      .length !== patch.unknownReadings
  ) {
    nextSentence()
  }
  if ('allowedMistakes' in patch) renderTries()
  if ('timerEnabled' in patch || 'timerSeconds' in patch) {
    const s = sentenceState
    if (s && !s.judged && state.mode !== 'speed') {
      s.timeTotalMs = settings.timerEnabled ? settings.timerSeconds * 1000 : null
      s.timeLeftMs = s.timeTotalMs
    }
    renderTimer(true)
  }
}

function renderSettings() {
  const body = document.body
  const reverse = state.mode === 'reverse'
  const peeked = !!sentenceState?.peeked

  body.classList.toggle('furigana', (settings.furigana && !reverse) || peeked)
  body.classList.toggle('hint-letter', settings.hintLetter && !reverse)
  body.classList.toggle('mincho', settings.mincho)
  body.classList.toggle('hover-lookup', settings.hoverLookup)
  body.classList.toggle(
    'translation-on',
    settings.translationEnabled && settings.language !== '',
  )
  body.classList.toggle('mode-reverse', reverse)
  body.classList.toggle('peek', peeked)
  body.classList.toggle('auto-advance', state.mode === 'speed')

  // Controls
  $('setFurigana').checked = settings.furigana
  $('setHint').checked = settings.hintLetter
  $('setHard').checked = !settings.furigana && !settings.hintLetter
  $('setHover').checked = settings.hoverLookup
  $('setTranslation').checked = settings.translationEnabled
  $('setAudio').checked = settings.audio
  $('setMincho').checked = settings.mincho
  $('setTimer').checked = settings.timerEnabled
  $('timerSeconds').value = settings.timerSeconds
  $('timerSecondsField').classList.toggle('disabled', !settings.timerEnabled)
  $('allowedMistakes').value =
    settings.allowedMistakes === null ? 'inf' : String(settings.allowedMistakes)
  $('speedSeconds').value = String(settings.speedSeconds)
  $('menuSpeedSeconds').value = String(settings.speedSeconds)
  $('languageSelect').value = settings.language
  const radio = document.querySelector(
    `input[name="unknownReadings"][value="${settings.unknownReadings}"]`,
  )
  if (radio) radio.checked = true

  for (const button of document.querySelectorAll('.quick')) {
    button.setAttribute('aria-pressed', String(!!settings[button.dataset.setting]))
  }

  renderTheme()
}

// THEME

function renderTheme() {
  const { colors, name } = applyTheme(settings)

  // The icon shows what the button will switch to
  const wantsSun = oppositeThemeName(settings) === 'light'
  const icon = wantsSun ? 'sun' : 'moon'
  const button = $('themeButton')
  if (button.dataset.icon !== icon) {
    button.dataset.icon = icon
    button.innerHTML = `<custom-icon name="${icon}"></custom-icon>`
  }

  for (const preset of document.querySelectorAll('#themePresets .preset')) {
    preset.classList.toggle('active', preset.dataset.theme === name)
  }
  for (const input of document.querySelectorAll('#colorPickers input')) {
    input.value = colors[input.dataset.color]
  }
  for (const dot of document.querySelectorAll('#accentSwatches .accent-dot')) {
    dot.classList.toggle('active', dot.dataset.color.toLowerCase() === colors.accent.toLowerCase())
  }
  const custom = document.querySelector('#themePresets [data-theme="custom"] .swatch')
  if (custom) {
    custom.style.setProperty('--a', colors.bg)
    custom.style.setProperty('--b', colors.surface)
    custom.style.setProperty('--c', colors.accent)
  }
}

function buildThemeControls() {
  const presets = $('themePresets')
  const entries = [
    ...Object.entries(PRESETS).map(([id, p]) => [id, p.label, p]),
    ['custom', 'Custom', resolveColors({ ...settings, theme: 'custom' })],
  ]
  for (const [id, label, p] of entries) {
    const button = document.createElement('button')
    button.className = 'preset'
    button.dataset.theme = id
    button.innerHTML = `<span class="swatch" style="--a:${p.bg};--b:${p.surface};--c:${p.accent}"></span>${label}`
    button.addEventListener('click', () => {
      if (id === 'custom') {
        updateSettings({
          theme: 'custom',
          customColors: { ...resolveColors(settings), ...settings.customColors },
        })
      } else {
        updateSettings({ theme: id })
      }
    })
    presets.append(button)
  }

  const swatches = $('accentSwatches')
  for (const color of ACCENT_SWATCHES) {
    const dot = document.createElement('button')
    dot.className = 'accent-dot'
    dot.dataset.color = color
    dot.title = color
    dot.style.setProperty('--c', color)
    dot.addEventListener('click', () => {
      updateSettings({
        theme: 'custom',
        customColors: { ...resolveColors(settings), accent: color },
      })
    })
    swatches.append(dot)
  }

  const pickers = $('colorPickers')
  for (const key of COLOR_KEYS) {
    const label = document.createElement('label')
    label.className = 'picker'
    label.innerHTML = `<input type="color" data-color="${key}" /><span>${COLOR_LABELS[key]}</span>`
    label.querySelector('input').addEventListener('input', (e) => {
      updateSettings({
        theme: 'custom',
        customColors: { ...resolveColors(settings), [key]: e.target.value },
      })
    })
    pickers.append(label)
  }

  $('resetColors').addEventListener('click', () => {
    updateSettings({
      customColors: {},
      theme: settings.theme === 'custom' ? 'auto' : settings.theme,
    })
  })

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (settings.theme === 'auto') renderSettings()
  })
}

// SETTINGS CONTROLS

function bindSwitch(id, key) {
  $(id).addEventListener('change', (e) => {
    updateSettings({ [key]: e.target.checked })
  })
}
bindSwitch('setFurigana', 'furigana')
bindSwitch('setHint', 'hintLetter')
bindSwitch('setHover', 'hoverLookup')
bindSwitch('setTranslation', 'translationEnabled')
bindSwitch('setAudio', 'audio')
bindSwitch('setMincho', 'mincho')
bindSwitch('setTimer', 'timerEnabled')

// One switch that turns both reading helpers off (or both back on)
$('setHard').addEventListener('change', (e) => {
  updateSettings(
    e.target.checked
      ? { furigana: false, hintLetter: false }
      : { furigana: true, hintLetter: true },
  )
})

$('languageSelect').addEventListener('change', (e) => {
  const language = e.target.value
  // Picking a language implies you want to see it
  updateSettings({
    language,
    ...(language !== '' && !settings.translationEnabled
      ? { translationEnabled: true }
      : {}),
  })
})

$('allowedMistakes').addEventListener('change', (e) => {
  updateSettings({
    allowedMistakes: e.target.value === 'inf' ? null : Number(e.target.value),
  })
})
$('timerSeconds').addEventListener('change', (e) => {
  const value = Math.max(3, Math.min(300, Math.round(Number(e.target.value)) || 15))
  updateSettings({ timerSeconds: value })
})
$('speedSeconds').addEventListener('change', (e) => {
  updateSettings({ speedSeconds: Number(e.target.value) })
  renderMenu()
})
$('menuSpeedSeconds').addEventListener('change', (e) => {
  updateSettings({ speedSeconds: Number(e.target.value) })
  renderMenu()
  e.target.blur()
})

for (const radio of document.querySelectorAll('input[name="unknownReadings"]')) {
  radio.addEventListener('change', () => {
    updateSettings({ unknownReadings: JSON.parse(radio.value) })
  })
}

for (const button of document.querySelectorAll('.quick')) {
  button.addEventListener('click', () => {
    const key = button.dataset.setting
    updateSettings({ [key]: !settings[key] })
    button.blur()
  })
}

$('themeButton').addEventListener('click', () => {
  updateSettings({ theme: oppositeThemeName(settings) })
})

$('resetKnown').addEventListener('click', () => {
  updateSettings({ knownReadings: [] })
  showToast('Known kanji forgotten')
})
$('clearVocab').addEventListener('click', () => {
  if (!confirm('Delete every word and kanji in your vocabulary?')) return
  store.clearVocab()
  resetVocabSelection()
  provider?.invalidate?.()
  updateVocabBadge()
  refreshVocabPage()
  renderMenu()
  showToast('Vocabulary cleared')
})

// DRAWER

function openDrawer() {
  state.drawerOpen = true
  document.body.classList.add('drawer-open')
  $('drawerBackdrop').hidden = false
  $('settingsDrawer').setAttribute('aria-hidden', 'false')
}
function closeDrawer() {
  state.drawerOpen = false
  document.body.classList.remove('drawer-open')
  $('drawerBackdrop').hidden = true
  $('settingsDrawer').setAttribute('aria-hidden', 'true')
  document.activeElement?.blur?.()
}
$('settingsButton').addEventListener('click', () => {
  state.drawerOpen ? closeDrawer() : openDrawer()
})
$('closeSettings').addEventListener('click', closeDrawer)
$('drawerBackdrop').addEventListener('click', closeDrawer)

// VIEWS

/** Where Back / Esc leaves the vocabulary page: the paused run, else the menu */
function returnView() {
  return state.previousView === 'game' && state.run && !state.run.over
    ? 'game'
    : 'menu'
}

function setView(view) {
  const sub = (v) => v === 'vocab' || v === 'stats'
  if (sub(view) && !sub(state.view)) state.previousView = state.view
  state.view = view
  document.body.dataset.view = view
  hideTip()
  if (view === 'menu') renderMenu()
  if (view === 'vocab') refreshVocabPage()
  if (view === 'stats') refreshStatsPage()
  if (view === 'game') {
    renderSettings()
    renderStats()
    // The stage was hidden, so measure again
    requestAnimationFrame(refitSentence)
  }
}

function renderMenu() {
  const run = state.run
  const active = run && !run.over
  $('resumeBox').hidden = !active
  if (active) {
    $('resumeText').textContent = `${MODES[run.mode].label} run paused · ${
      run.sentences
    } sentence${run.sentences === 1 ? '' : 's'} done`
  }
  const bests = store.getBests()
  $('metaClassic').textContent = bests['streak-classic']
    ? `Best streak: ${bests['streak-classic']}`
    : ''
  const weak = store.weakItemCount()
  $('metaWeakness').textContent = weak
    ? `${weak} weak word${weak === 1 ? '' : 's'} tracked`
    : 'Nothing tracked yet: sentences are random until you make mistakes'
  const speedBest = bests[`speed-${settings.speedSeconds}`]
  $('metaSpeed').textContent = speedBest ? `Best: ${speedBest} sentences` : ''
  $('metaReverse').textContent = bests['streak-reverse']
    ? `Best streak: ${bests['streak-reverse']}`
    : ''
}

function updateVocabBadge() {
  const { words, kanji } = store.vocabCounts()
  $('vocabBadge').textContent = words + kanji
}

const lobby = initLobby({
  onStart: (mode) => startRun(mode),
  isActive: () => state.view === 'menu' && !state.drawerOpen && !state.summaryOpen,
})
$('menuButton').addEventListener('click', () => {
  closeDrawer()
  setView('menu')
})
$('vocabButton').addEventListener('click', () => {
  closeDrawer()
  setView('vocab')
})
$('statsButton').addEventListener('click', () => {
  closeDrawer()
  setView('stats')
})
addEventListener('pagehide', () => recordRunOnce(state.run))
$('resumeButton').addEventListener('click', resumeRun)
$('endRunButton').addEventListener('click', () => endRun('manual'))

// STATS, TIMER

function renderStats() {
  const run = state.run
  $('streakValue').textContent = run ? run.streak : 0
  $('accuracyValue').textContent =
    run && run.sentences ? `${Math.round((100 * run.correct) / run.sentences)}%` : '–'
  $('modeLabel').textContent =
    run && !run.over ? MODES[run.mode].label : 'Modes'
  $('speedStat').classList.toggle('idle', !run || run.wpmCount === 0)
}

let lastTimerText = ''
function renderTimer(force = false) {
  const run = state.run
  let left = null
  let total = null
  if (run && !run.over) {
    if (run.timeLeftMs !== null) {
      left = run.timeLeftMs
      total = run.totalSeconds * 1000
    } else if (sentenceState && sentenceState.timeLeftMs !== null) {
      left = sentenceState.timeLeftMs
      total = sentenceState.timeTotalMs
    }
  }
  $('timerStat').hidden = left === null
  document.body.classList.toggle('has-timer', left !== null)
  if (left === null) {
    lastTimerText = ''
    return
  }
  const seconds = Math.ceil(left / 1000)
  const text =
    state.mode === 'speed'
      ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
      : left < 10000
      ? (left / 1000).toFixed(1)
      : String(seconds)
  const low = left / total < 0.25
  if (text !== lastTimerText || force) {
    lastTimerText = text
    $('timerValue').textContent = text
    $('timerStat').classList.toggle('low', low)
  }
  $('timerBar').style.setProperty('--p', Math.max(0, left / total))
  $('timerTrack').classList.toggle('low', low)
}

function isPlaying() {
  const run = state.run
  return (
    state.view === 'game' &&
    !state.drawerOpen &&
    !state.summaryOpen &&
    !!run &&
    !run.over &&
    !!sentence &&
    !loadingNext
  )
}

let lastFrame = 0
function frame(now) {
  requestAnimationFrame(frame)
  // Clamp so a long pause (tab in background) does not eat the timer
  const dt = lastFrame ? Math.min(now - lastFrame, 250) : 0
  lastFrame = now
  if (!isPlaying()) return

  const run = state.run
  run.elapsedMs += dt

  if (run.timeLeftMs !== null) {
    run.timeLeftMs -= dt
    if (run.timeLeftMs <= 0) {
      run.timeLeftMs = 0
      renderTimer()
      endRun('time')
      return
    }
  }
  const s = sentenceState
  if (s && !s.judged && s.timeLeftMs !== null) {
    s.timeLeftMs -= dt
    if (s.timeLeftMs <= 0) {
      s.timeLeftMs = 0
      renderTimer()
      judge('timeout')
      return
    }
  }
  renderTimer()
}

// SUMMARY

function showToast(message, duration = 2200) {
  const toast = $('toast')
  toast.textContent = message
  toast.classList.add('show')
  clearTimeout(showToast.timer)
  showToast.timer = setTimeout(() => toast.classList.remove('show'), duration)
}

function formatDuration(ms) {
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function showSummary(run, missed, newBest) {
  state.summaryOpen = true
  closeDrawer()
  hideTip()
  $('summaryTitle').textContent =
    run.reason === 'time'
      ? "Time's up!"
      : run.reason === 'timeout'
      ? 'Out of time'
      : 'Run finished'
  $('summarySubtitle').textContent = `${MODES[run.mode].label} mode${
    run.mode === 'speed' ? ` · ${run.totalSeconds}s` : ''
  }`

  const accuracy = run.sentences ? Math.round((100 * run.correct) / run.sentences) : 0
  const avgWpm = run.wpmCount ? Math.round(run.wpmSum / run.wpmCount) : 0
  const stats = [
    [run.mode === 'speed' ? 'Score' : 'Correct', run.correct, newBest && run.mode === 'speed'],
    ['Sentences', run.sentences],
    ['Accuracy', run.sentences ? `${accuracy}%` : '–'],
    ['Best streak', run.bestStreak, newBest && run.mode !== 'speed'],
    ['Avg speed', avgWpm ? `${avgWpm} wpm` : '–'],
    ['Time', formatDuration(run.elapsedMs)],
  ]
  $('summaryStats').innerHTML = stats
    .map(
      ([label, value, best]) =>
        `<div class="sum-stat${best ? ' best' : ''}"><b>${value}</b><span>${label}${
          best ? ' · new best' : ''
        }</span></div>`,
    )
    .join('')

  const missedBox = $('summaryMissed')
  missedBox.hidden = !missed
  if (missed) {
    missedBox.innerHTML = `<b>You ran out of time on</b><div class="jp">${escapeHTML(
      missed.text,
    )}</div>${
      missed.translation
        ? `<div class="tr">${escapeHTML(missed.translation)}</div>`
        : ''
    }`
  }

  const hardBox = $('summaryHard')
  const hard = [...run.struggles.values()].sort((a, b) => b.n - a.n).slice(0, 6)
  hardBox.hidden = hard.length === 0
  hardBox.innerHTML = hard.length
    ? `<b>Tripped you up</b><div>${hard
        .map(
          (w) =>
            `<span class="tag">${escapeHTML(w.text)} <small>${escapeHTML(
              w.kana,
            )} ×${w.n}</small></span>`,
        )
        .join('')}</div>`
    : ''

  $('summaryOverlay').hidden = false
  $('playAgainButton').focus({ preventScroll: true })
}

function hideSummary() {
  state.summaryOpen = false
  $('summaryOverlay').hidden = true
}

$('playAgainButton').addEventListener('click', () => {
  startRun(state.run?.mode || 'classic')
})
$('summaryMenuButton').addEventListener('click', () => {
  hideSummary()
  setView('menu')
})
$('summaryVocabButton').addEventListener('click', () => {
  hideSummary()
  setView('vocab')
})

// KEYBOARD

function simulateButtonPress(button) {
  button?.animate([{ scale: 0.94 }, {}], { duration: 250, easing: 'ease-in' })
}

function isTypingTarget(target) {
  if (!target || !target.tagName) return false
  if (target.isContentEditable) return true
  if (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return true
  if (target.tagName === 'INPUT') {
    return !['checkbox', 'radio', 'button', 'submit'].includes(target.type)
  }
  return false
}

addEventListener('keydown', (e) => {
  const { key, ctrlKey, metaKey, altKey, shiftKey } = e

  if (key === 'Escape') {
    if (state.summaryOpen) {
      hideSummary()
      setView('menu')
    } else if (state.drawerOpen) closeDrawer()
    else if (state.view === 'vocab' || state.view === 'stats') setView(returnView())
    else if (state.view === 'menu') resumeRun()
    else resetSentence()
    return
  }

  if (isTypingTarget(e.target)) return
  // Don't intercept keyboard shortcuts
  if (ctrlKey || metaKey) return

  if (state.summaryOpen) {
    if (key === 'Enter') {
      e.preventDefault()
      startRun(state.run?.mode || 'classic')
    }
    return
  }
  if (state.drawerOpen) return

  if (state.view === 'menu') {
    const mode = { 1: 'classic', 2: 'weakness', 3: 'speed', 4: 'reverse' }[key]
    if (mode) startRun(mode)
    // Enter on a focused button/link already clicks it natively
    else if (key === 'Enter' && !e.target.closest?.('button, a'))
      startRun(lobby.getSelected())
    return
  }
  if (state.view !== 'game') return

  // ⌥Option on Mac can be used to produce characters
  // Bug: outside of Mac, Alt-shortcuts trigger input
  if (altKey && key !== 'Alt') {
    onInput(key)
    return
  }

  if (key === 'Tab') {
    e.preventDefault()
    if (state.mode === 'reverse') peek()
    else {
      updateSettings({ furigana: !settings.furigana })
      simulateButtonPress($('quickFurigana'))
    }
    return
  }

  if (key === 'Enter') {
    e.preventDefault()
    onEnter()
    return
  }

  if (key === 'Backspace' || key === 'Delete') {
    resetSentence()
    return
  }

  if (key === ' ') {
    e.preventDefault()
    if (shiftKey) {
      if (settings.audio) updateSettings({ audio: false })
    } else if (settings.audio) playAudio()
    else updateSettings({ audio: true })
    simulateButtonPress($('quickAudio'))
    return
  }

  // Input expects a single character
  if (key.length === 1) {
    e.preventDefault()
    onInput(key)
  }
})

// START

initStatsPage({ onBack: () => setView(returnView()), showToast })
initVocabPage({
  onBack: () => setView(returnView()),
  onVocabChanged: () => {
    updateVocabBadge()
    renderMenu()
  },
  showToast,
})
buildThemeControls()
renderSettings()
updateVocabBadge()
renderMenu()
renderStats()
requestAnimationFrame(frame)

document.fonts.ready.then((fontFaceSet) => {
  document.body.classList.remove('loading')
  refitSentence()
  setTimeout(async () => {
    await fontFaceSet.load('1em noto-sans')
    await fontFaceSet.load('1em noto-serif')
    refitSentence()
  }, 100)
})
