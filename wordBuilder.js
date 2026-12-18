const punctuation = /^[\p{P}\p{S}\s]+$/u
const kanjiRegex = /[\u3400-\u9fff]/

export function isKanjiCharacter(character) {
  return kanjiRegex.test(character)
}

export function buildWords(sentence, parts) {
  if (!Intl.Segmenter) return []
  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' })
  const byIndex = []
  let offset = 0
  for (const part of parts) {
    const text = part.text || ''
    for (const character of text) {
      byIndex[offset++] = part
    }
  }

  const words = []
  for (const { segment, index } of Array.from(segmenter.segment(sentence))) {
    if (punctuation.test(segment)) continue
    const matching = []
    for (let i = index; i < index + segment.length; i++) matching.push(byIndex[i])
    const readings = [...new Set(matching.filter((p) => p?.reading).map((p) => p.reading))]
    words.push({
      text: segment,
      reading: readings.length ? readings.map((reading) => reading.split('|')[1] || '').join('') : '',
      kanji: [...segment].some(isKanjiCharacter),
    })
  }
  return words
}
