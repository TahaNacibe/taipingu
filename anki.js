// Anki export. Produces a tab-separated text file with Anki's import headers,
// so File > Import in Anki creates the deck, note type and tags automatically.

import { getCachedMeaning } from './dict.js'

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

/** Anki fields can't contain tabs or raw newlines */
const clean = (html) => html.replace(/[\t\r\n]+/g, ' ')

function backOfWord(item, info) {
  const parts = []
  parts.push(`<div class="reading">${esc(item.kana)}</div>`)
  if (info?.meanings?.length) {
    parts.push(
      `<div class="meaning">${info.meanings.map(esc).join('<br>')}</div>`,
    )
  }
  if (item.example?.text) {
    parts.push('<hr>')
    parts.push(`<div class="example">${esc(item.example.text)}</div>`)
    if (item.example.translation) {
      parts.push(`<div class="translation">${esc(item.example.translation)}</div>`)
    }
  }
  return parts.join('')
}

function backOfKanji(item, info) {
  const parts = []
  if (info?.meanings?.length) {
    parts.push(`<div class="meaning">${info.meanings.map(esc).join(', ')}</div>`)
  }
  const readings = []
  if (info?.on?.length) readings.push(`On: ${info.on.join('、')}`)
  if (info?.kun?.length) readings.push(`Kun: ${info.kun.join('、')}`)
  if (readings.length) {
    parts.push(`<div class="reading">${readings.map(esc).join('<br>')}</div>`)
  }
  if (item.word?.text) {
    parts.push(
      `<div class="seen-in">${esc(item.word.text)} (${esc(item.word.kana)})</div>`,
    )
  }
  if (item.example?.text) {
    parts.push('<hr>')
    parts.push(`<div class="example">${esc(item.example.text)}</div>`)
    if (item.example.translation) {
      parts.push(`<div class="translation">${esc(item.example.translation)}</div>`)
    }
  }
  return parts.join('')
}

/**
 * @param {any[]} items vocabulary items (see store.listVocab)
 * @param {{deckName?: string}} [options]
 */
export function buildAnkiText(items, { deckName = 'Taipingu' } = {}) {
  const lines = [
    '#separator:tab',
    '#html:true',
    '#notetype:Basic',
    `#deck:${deckName}`,
    '#tags column:3',
  ]
  for (const item of items) {
    const info = getCachedMeaning(item)
    const front = esc(item.text)
    const back =
      item.type === 'kanji' ? backOfKanji(item, info) : backOfWord(item, info)
    const tag = item.type === 'kanji' ? 'taipingu kanji' : 'taipingu word'
    lines.push([clean(front), clean(back), tag].join('\t'))
  }
  return lines.join('\n') + '\n'
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
