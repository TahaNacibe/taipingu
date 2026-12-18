// Persistence: settings, vocabulary (every word/kanji you have seen),
// cached dictionary lookups and best scores. Everything lives in localStorage.

const SETTINGS_KEY = 'taipingu'
const VOCAB_KEY = 'taipingu-vocab'
const DICT_KEY = 'taipingu-dict'
const BESTS_KEY = 'taipingu-bests'

export const DEFAULT_SETTINGS = {
  language: 'eng',
  translationEnabled: true,
  furigana: true,
  hintLetter: true,
  audio: false,
  mincho: false,
  hoverLookup: true,
  /** @type {null | 0 | 1} */
  unknownReadings: null,
  knownReadings: [],
  /** Mistakes allowed per sentence before it counts as incorrect (null = unlimited) */
  allowedMistakes: 3,
  timerEnabled: false,
  timerSeconds: 15,
  speedSeconds: 60,
  theme: 'auto',
  customColors: {},
}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}
function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    console.warn('Could not save', key, error)
  }
}

// SETTINGS

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...readJSON(SETTINGS_KEY, {}) }
}
export function saveSettings(settings) {
  writeJSON(SETTINGS_KEY, settings)
}

// TEXT HELPERS

export const isHan = (ch) => /\p{Script=Han}/u.test(ch)

/**
 * Group the "parts" of a parsed sentence into words that have a reading.
 * "月給" is stored as two parts (月/げっ, 給/きゅう) sharing one reading key.
 * @returns {{key: string, text: string, kana: string}[]}
 */
export function getSentenceWords(sentence) {
  const words = []
  const byKey = new Map()
  let last = null
  for (const part of sentence.parts) {
    if (!part.reading) {
      last = null
      continue
    }
    if (last && last.key === part.reading) {
      last.text += part.text
      last.kana += part.transcription || ''
      continue
    }
    last = { key: part.reading, text: part.text, kana: part.transcription || '' }
    if (!byKey.has(last.key)) {
      byKey.set(last.key, last)
      words.push(last)
    }
  }
  return words
}

// VOCABULARY

let vocab = null
function ensureVocab() {
  if (!vocab) {
    const saved = readJSON(VOCAB_KEY, null)
    vocab = {
      version: 1,
      words: saved?.words || {},
      kanji: saved?.kanji || {},
    }
  }
  return vocab
}

let vocabSaveTimer = null
function persistVocab() {
  clearTimeout(vocabSaveTimer)
  vocabSaveTimer = setTimeout(flushVocab, 250)
}
export function flushVocab() {
  clearTimeout(vocabSaveTimer)
  if (vocab) writeJSON(VOCAB_KEY, vocab)
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushVocab)
  window.addEventListener('pagehide', flushVocab)
}

/**
 * Record that a sentence was played.
 * @param sentence parsed sentence (see parseSentenceObject)
 * @param {{correct: boolean, mistakes: {words: Object<string,number>, kanji: Object<string,number>}, translation?: string}} result
 */
export function recordSentence(sentence, result, now = Date.now()) {
  const v = ensureVocab()
  const words = getSentenceWords(sentence)
  if (!words.length) return
  const example = {
    text: sentence.text,
    translation: result.translation || '',
    id: sentence.id || null,
  }
  const wordMistakes = result.mistakes?.words || {}
  const kanjiMistakes = result.mistakes?.kanji || {}

  const kanjiSeen = new Map() // kanji -> word it appeared in
  for (const w of words) {
    const e = (v.words[w.key] ||= {
      text: w.text,
      kana: w.kana,
      seen: 0,
      wrong: 0,
      mistakes: 0,
      first: now,
    })
    const m = wordMistakes[w.key] || 0
    e.seen++
    e.mistakes += m
    if (m > 0 && !result.correct) e.wrong++
    e.last = now
    e.example = example
    for (const ch of w.text) {
      if (isHan(ch)) kanjiSeen.set(ch, w)
    }
  }
  for (const [ch, w] of kanjiSeen) {
    const e = (v.kanji[ch] ||= {
      seen: 0,
      wrong: 0,
      mistakes: 0,
      first: now,
    })
    const m = kanjiMistakes[ch] || 0
    e.seen++
    e.mistakes += m
    if (m > 0 && !result.correct) e.wrong++
    e.last = now
    e.example = example
    e.word = { text: w.text, kana: w.kana }
  }
  persistVocab()
}

/** @typedef {{type: 'word'|'kanji', id: string, key: string, text: string, kana: string, seen: number, wrong: number, mistakes: number, last: number, example?: any, word?: any}} VocabItem */

/** @returns {VocabItem[]} */
export function listVocab() {
  const v = ensureVocab()
  const items = []
  for (const [key, e] of Object.entries(v.words)) {
    items.push({ ...e, type: 'word', id: `word:${key}`, key, kana: e.kana })
  }
  for (const [ch, e] of Object.entries(v.kanji)) {
    items.push({ ...e, type: 'kanji', id: `kanji:${ch}`, key: ch, text: ch, kana: '' })
  }
  return items
}

export function vocabCounts() {
  const v = ensureVocab()
  return {
    words: Object.keys(v.words).length,
    kanji: Object.keys(v.kanji).length,
  }
}

export function removeVocab(ids) {
  const v = ensureVocab()
  for (const id of ids) {
    const [type, ...rest] = id.split(':')
    const key = rest.join(':')
    if (type === 'word') delete v.words[key]
    if (type === 'kanji') delete v.kanji[key]
  }
  persistVocab()
}
export function clearVocab() {
  vocab = { version: 1, words: {}, kanji: {} }
  flushVocab()
}

/** How badly the player struggles with an item (0 = fine) */
export function weaknessOf(e) {
  const bad = (e.mistakes || 0) + 2 * (e.wrong || 0)
  if (!bad) return 0
  return Math.min(6, bad / (e.seen + 1))
}

/** Map of word key ("日本語|にほんご") -> weakness, only for items with mistakes */
export function getWeaknessWeights() {
  const weights = new Map()
  for (const [key, e] of Object.entries(ensureVocab().words)) {
    const w = weaknessOf(e)
    if (w > 0) weights.set(key, w)
  }
  return weights
}

export function weakItemCount() {
  return getWeaknessWeights().size
}

// DICTIONARY CACHE

let dict = null
let dictTimer = null
export function getCachedLookup(key) {
  dict ||= readJSON(DICT_KEY, {})
  return dict[key] || null
}
export function setCachedLookup(key, value) {
  dict ||= readJSON(DICT_KEY, {})
  dict[key] = value
  clearTimeout(dictTimer)
  dictTimer = setTimeout(() => writeJSON(DICT_KEY, dict), 500)
}

// BEST SCORES

export function getBests() {
  return readJSON(BESTS_KEY, {})
}
/** @returns {boolean} true if this is a new best */
export function submitBest(name, value) {
  const bests = getBests()
  if (value > (bests[name] || 0)) {
    bests[name] = value
    writeJSON(BESTS_KEY, bests)
    return true
  }
  return false
}

// STATS: one record per finished (or abandoned) run, kept in localStorage

const STATS_KEY = 'taipingu-stats'
const MAX_SESSIONS = 1500
let statsCache = null

/** @typedef {{t: number, mode: string, sentences: number, correct: number, mistakes: number, bestStreak: number, seconds: number, wpm: number}} Session */

/** @returns {Session[]} oldest first */
export function getSessions() {
  statsCache ||= readJSON(STATS_KEY, { version: 1, sessions: [] })
  return statsCache.sessions
}

export function recordSession(run) {
  if (!run || !run.sentences) return
  const sessions = getSessions()
  sessions.push({
    t: Date.now(),
    mode: run.mode,
    sentences: run.sentences,
    correct: run.correct,
    mistakes: run.mistakes,
    bestStreak: run.bestStreak,
    seconds: Math.round((run.elapsedMs || 0) / 1000),
    wpm: run.wpmCount ? Math.round(run.wpmSum / run.wpmCount) : 0,
  })
  if (sessions.length > MAX_SESSIONS) sessions.splice(0, sessions.length - MAX_SESSIONS)
  writeJSON(STATS_KEY, statsCache)
}

export function clearSessions() {
  statsCache = { version: 1, sessions: [] }
  writeJSON(STATS_KEY, statsCache)
}
