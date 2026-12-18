// Online dictionary lookups for the hover tooltip and the Anki export.
// Uses kanjiapi.dev (free, no API key, allows requests from the browser).
// Successful lookups are cached in localStorage so each item is fetched once.

import { getCachedLookup, setCachedLookup } from './store.js'

const API = 'https://kanjiapi.dev/v1'
const RETRY_AFTER_MS = 30_000

const failedAt = new Map()
const inflight = new Map()

export function jishoUrl(query) {
  return `https://jisho.org/search/${encodeURIComponent(query)}`
}

const toHiragana = (s) =>
  (s || '').replace(/[\u30a1-\u30f6]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0x60),
  )

async function fetchJSON(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

async function cached(key, loader) {
  const hit = getCachedLookup(key)
  if (hit) return hit
  if (failedAt.has(key) && Date.now() - failedAt.get(key) < RETRY_AFTER_MS) {
    return null
  }
  if (inflight.has(key)) return inflight.get(key)
  const promise = loader()
    .then((value) => {
      setCachedLookup(key, value)
      return value
    })
    .catch((error) => {
      console.warn('Lookup failed', key, error)
      failedAt.set(key, Date.now())
      return null
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, promise)
  return promise
}

/** @returns {Promise<{meanings: string[], on: string[], kun: string[], jlpt: number|null, strokes: number|null} | null>} */
export function lookupKanji(ch) {
  return cached(`k:${ch}`, async () => {
    const data = await fetchJSON(`${API}/kanji/${encodeURIComponent(ch)}`)
    return {
      meanings: data.meanings || [],
      on: data.on_readings || [],
      kun: data.kun_readings || [],
      jlpt: data.jlpt ?? null,
      strokes: data.stroke_count ?? null,
    }
  })
}

/** @returns {Promise<{meanings: string[]} | null>} */
export function lookupWord(word, kana) {
  return cached(`w:${word}|${kana}`, async () => {
    const entries = await fetchJSON(`${API}/words/${encodeURIComponent(word)}`)
    if (!Array.isArray(entries) || !entries.length) return { meanings: [] }
    const target = toHiragana(kana)
    const entry =
      entries.find((e) =>
        e.variants?.some((v) => toHiragana(v.pronounced) === target),
      ) || entries[0]
    const meanings = (entry.meanings || [])
      .slice(0, 4)
      .map((m) => (m.glosses || []).slice(0, 3).join('; '))
      .filter(Boolean)
    return { meanings }
  })
}

/** Cached meaning for a vocabulary item, or null if it was never looked up */
export function getCachedMeaning(item) {
  return getCachedLookup(
    item.type === 'kanji' ? `k:${item.key}` : `w:${item.key}`,
  )
}

/** Look up an item (word or kanji) from the vocabulary list */
export function lookupItem(item) {
  return item.type === 'kanji'
    ? lookupKanji(item.key)
    : lookupWord(item.text, item.kana)
}

/**
 * Look up many items, a few at a time.
 * @param {any[]} items vocabulary items
 * @param {(done: number, total: number) => void} [onProgress]
 */
export async function lookupMany(items, onProgress, concurrency = 4) {
  const todo = items.filter((item) => !getCachedMeaning(item))
  let done = 0
  onProgress?.(0, todo.length)
  let index = 0
  async function worker() {
    while (index < todo.length) {
      const item = todo[index++]
      await lookupItem(item)
      onProgress?.(++done, todo.length)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return todo.length
}
