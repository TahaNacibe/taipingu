import { parseSentenceObject } from './shared.mjs'

// Polyfill set union and intersection
// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Set/intersection#browser_compatibility
if (!Set.prototype.union) {
  Set.prototype.union = function (setB) {
    const union = new Set(this)
    for (const elem of setB) union.add(elem)
    return union
  }
}
if (!Set.prototype.intersection) {
  Set.prototype.intersection = function (setB) {
    const intersection = new Set()
    for (const elem of setB) if (this.has(elem)) intersection.add(elem)
    return intersection
  }
}
if (!Set.prototype.difference) {
  Set.prototype.difference = function (setB) {
    const difference = new Set(this)
    for (const elem of setB) difference.delete(elem)
    return difference
  }
}

//

async function fetchJSON(path) {
  return fetch(path).then((r) => r.json())
}

const jsonCache = {}
async function fetchJSONCached(path) {
  if (!jsonCache[path]) {
    jsonCache[path] = fetchJSON(path)
  }
  return jsonCache[path]
}

//

export async function getLanguages() {
  return fetchJSONCached(import.meta.resolve(`./data/languages.json`))
}

//

async function getIdSet(path) {
  const ids = await fetchJSONCached(import.meta.resolve(`./data/${path}.json`))
  return new Set(ids)
}

let _readingsBySentence
export async function getReadingsBySentence() {
  if (!_readingsBySentence) {
    _readingsBySentence = (
      await fetchJSON(import.meta.resolve(`./data/readings-by-sentence.json`))
    ).map((readings) => new Set(readings))
  }
  return _readingsBySentence
}

async function getSentenceIds({
  audio,
  language,
  knownReadings,
  unknownReadings,
}) {
  let ids = await (language === ''
    ? getIdSet('sentences')
    : getIdSet(`sentences-by-language/${language}`))

  if (audio) {
    ids = ids.intersection(await getIdSet('sentences-with-audio'))
  }

  if (unknownReadings !== null) {
    const knownReadingsSet = new Set(knownReadings)

    const readingsBySentence = await getReadingsBySentence()

    for (const [id, readings] of readingsBySentence.entries()) {
      if (readings.difference(knownReadingsSet).size !== unknownReadings) {
        ids.delete(id)
      }
    }
  }

  return Array.from(ids)
}

//

async function getSentence(id) {
  // return fetchJSON(import.meta.resolve(`./data/sentence/${id}.json`))
  const chunkSize = await fetchJSONCached(
    import.meta.resolve('./chunk-size.json'),
  )
  const chunk = await fetchJSONCached(
    import.meta.resolve(`./data/chunks/${Math.floor(id / chunkSize)}.json`),
  )
  return chunk[id % chunkSize]
}

//

function makeIdRandomizer(ids) {
  const seenIds = new Set()

  return () => {
    if (seenIds.size >= 0.9 * ids.length) seenIds.clear()
    let randomId
    do randomId = ids[Math.floor(Math.random() * ids.length)]
    while (seenIds.has(randomId))
    seenIds.add(randomId)
    return randomId
  }
}

export function makeSentenceProvider(settings) {
  const promisedIds = getSentenceIds(settings)
  const promisedIdRandomizer = promisedIds.then(makeIdRandomizer)

  async function getRandomSentence() {
    const id = (await promisedIdRandomizer)()
    if (id === undefined) {
      // TODO: no sentences; what to do?
      return
    }
    const sentence = await getSentence(id)
    return parseSentenceObject(sentence)
  }

  const promisedSentenceBuffer = []

  function preloadSentence() {
    promisedSentenceBuffer.push(getRandomSentence())
  }

  for (let i = 0; i < 5; i++) preloadSentence()

  return {
    async count() {
      const ids = await promisedIds
      return ids.length
    },
    next() {
      preloadSentence()
      return promisedSentenceBuffer.shift()
    },
  }
}

//

/**
 * Like makeSentenceProvider, but favours sentences that contain words the
 * player struggles with.
 * @param {object} settings same filters as makeSentenceProvider
 * @param {() => Map<string, number>} getWeights word reading key -> weakness
 */
export function makeWeaknessProvider(settings, getWeights) {
  const promisedIds = getSentenceIds(settings)
  const promisedIdRandomizer = promisedIds.then(makeIdRandomizer)

  const POOL_SIZE = 300
  const WEAK_PROBABILITY = 0.8
  const RECENT = 12

  let pool = null // [id, score][] sorted best-first
  const recent = []

  async function buildPool() {
    const weights = getWeights()
    if (weights.size === 0) return []
    const ids = await promisedIds
    const readingsBySentence = await getReadingsBySentence()
    const scored = []
    for (const id of ids) {
      const readings = readingsBySentence[id]
      if (!readings) continue
      let score = 0
      for (const reading of readings) score += weights.get(reading) ?? 0
      if (score > 0) scored.push([id, score])
    }
    scored.sort((a, b) => b[1] - a[1])
    return scored.slice(0, POOL_SIZE)
  }

  function pickFromPool() {
    const candidates = pool.filter(([id]) => !recent.includes(id))
    const list = candidates.length ? candidates : pool
    const total = list.reduce((sum, [, score]) => sum + score, 0)
    let roll = Math.random() * total
    for (const [id, score] of list) {
      roll -= score
      if (roll <= 0) return id
    }
    return list.at(-1)[0]
  }

  return {
    async count() {
      return (await promisedIds).length
    },
    /** Call after the player's weaknesses changed */
    invalidate() {
      pool = null
    },
    /** Whether the last sentence was picked because of a weakness */
    lastWasTargeted: false,
    async next() {
      pool ||= await buildPool()
      let id
      this.lastWasTargeted = false
      if (pool.length && Math.random() < WEAK_PROBABILITY) {
        id = pickFromPool()
        this.lastWasTargeted = true
      } else {
        id = (await promisedIdRandomizer)()
      }
      if (id === undefined) return
      recent.push(id)
      if (recent.length > RECENT) recent.shift()
      return parseSentenceObject(await getSentence(id))
    },
  }
}
