// The Vocabulary page: every word and kanji you have seen, with filters,
// selection, online meaning lookups and Anki export.

import * as store from './store.js'
import { getCachedMeaning, lookupMany } from './dict.js'
import { buildAnkiText, downloadText } from './anki.js'

const PAGE_SIZE = 200

const $ = (id) => document.getElementById(id)
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

let filter = 'all' // 'all' | 'word' | 'kanji'
let query = ''
let sort = 'last'
let limit = PAGE_SIZE
let busy = false
/** ids ("word:日本語|にほんご", "kanji:日") of the selected rows */
const selected = new Set()

let onChange = () => {}
let toast = () => {}

function meaningOf(item) {
  if (item.type === 'kanji') return '' // meanings only for words
  const info = getCachedMeaning(item)
  if (!info?.meanings?.length) return ''
  return info.meanings.join(item.type === 'kanji' ? ', ' : ' · ')
}

/** Onyomi / kunyomi of a kanji, from the cached lookup */
function readingsOf(item) {
  if (item.type !== 'kanji') return { on: '', kun: '' }
  const info = getCachedMeaning(item)
  return {
    on: (info?.on || []).join('、'),
    kun: (info?.kun || []).join('、'),
  }
}

function ago(timestamp) {
  if (!timestamp) return ''
  const minutes = Math.round((Date.now() - timestamp) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 60) return `${days}d ago`
  return new Date(timestamp).toLocaleDateString()
}

const SORTERS = {
  last: (a, b) => (b.last || 0) - (a.last || 0),
  mistakes: (a, b) => b.mistakes - a.mistakes || b.wrong - a.wrong,
  seen: (a, b) => b.seen - a.seen,
  text: (a, b) => a.text.localeCompare(b.text, 'ja'),
}

/** Items matching the current filter and search, sorted */
function getVisibleItems() {
  let items = store.listVocab()
  // A single-kanji word would show up twice (as a word and as a kanji): keep the word
  const wordTexts = new Set(items.filter((i) => i.type === 'word').map((i) => i.text))
  items = items.filter((i) => !(i.type === 'kanji' && wordTexts.has(i.text)))
  if (filter !== 'all') items = items.filter((i) => i.type === filter)
  const q = query.trim().toLowerCase()
  if (q) {
    items = items.filter(
      (i) =>
        i.text.includes(q) ||
        (i.kana || '').includes(q) ||
        meaningOf(i).toLowerCase().includes(q) ||
        readingsOf(i).on.includes(q) ||
        readingsOf(i).kun.includes(q),
    )
  }
  return items.sort(SORTERS[sort] || SORTERS.last)
}

function render() {
  const all = getVisibleItems()
  const shown = all.slice(0, limit)
  const counts = store.vocabCounts()

  $('vocabSummary').textContent = `${counts.words} words · ${counts.kanji} kanji`

  const list = $('vocabList')
  list.innerHTML = shown
    .map((item) => {
      const meaning = meaningOf(item)
      const { on, kun } = readingsOf(item)
      return `<div class="v-row${selected.has(item.id) ? ' selected' : ''}" data-id="${esc(item.id)}">
        <label class="v-check"><input type="checkbox" tabindex="-1" style="pointer-events:none" ${selected.has(item.id) ? 'checked' : ''} /></label>
        <span class="v-text">${esc(item.text)}<span class="v-kind">${item.type}</span></span>
        <span class="v-kana">${esc(item.kana)}</span>
        <span class="v-on">${esc(on)}</span>
        <span class="v-kun">${esc(kun)}</span>
        <span class="v-meaning" title="${esc(meaning)}">${esc(meaning) || '<span class="muted">–</span>'}</span>
        <span class="v-num">${item.seen}</span>
        <span class="v-num${item.mistakes ? ' bad' : ''}">${item.mistakes}</span>
        <span class="v-date">${ago(item.last)}</span>
      </div>`
    })
    .join('')

  const empty = $('vocabEmpty')
  empty.hidden = all.length > 0
  if (!all.length) {
    empty.textContent =
      counts.words + counts.kanji === 0
        ? 'Nothing here yet. Play a few sentences and every word and kanji you meet will be collected on this page.'
        : 'No items match your filter.'
  }

  $('vocabShowMore').hidden = all.length <= limit
  $('vocabShowMore').textContent = `Show more (${all.length - limit} left)`

  pullKanjiReadings(shown)

  const allShownSelected = all.length > 0 && all.every((i) => selected.has(i.id))
  $('vocabSelectAll').checked = allShownSelected
  $('selectedCount').textContent = selected.size
  $('exportSelected').disabled = busy || selected.size === 0
  $('removeSelected').disabled = busy || selected.size === 0
  for (const id of ['exportAll', 'exportWords', 'exportKanji', 'fetchMeanings']) {
    $(id).disabled = busy
  }
}

// Kanji readings are fetched once in the background and cached (localStorage)
const pulled = new Set()
let pulling = false
async function pullKanjiReadings(items) {
  const todo = items.filter(
    (i) => i.type === 'kanji' && !getCachedMeaning(i) && !pulled.has(i.id),
  )
  if (!todo.length || pulling) return
  pulling = true
  todo.forEach((i) => pulled.add(i.id))
  try {
    await lookupMany(todo, undefined, 4)
  } finally {
    pulling = false
    render()
  }
}

function setBusy(value, message = '') {
  busy = value
  $('vocabBusy').textContent = message
  for (const id of [
    'exportAll',
    'exportWords',
    'exportKanji',
    'exportSelected',
    'fetchMeanings',
    'removeSelected',
  ]) {
    $(id).disabled = value
  }
}

async function fetchMeanings(items) {
  const total = await lookupMany(items, (done, count) => {
    $('vocabBusy').textContent = count
      ? `Looking up meanings… ${done}/${count}`
      : ''
  })
  return total
}

async function exportItems(items, scope) {
  if (busy) return
  if (!items.length) {
    toast('Nothing to export yet')
    return
  }
  setBusy(true)
  try {
    if ($('includeMeanings').checked) {
      await fetchMeanings(items)
    }
    const text = buildAnkiText(items)
    const date = new Date().toISOString().slice(0, 10)
    downloadText(`taipingu-${scope}-${date}.txt`, text)
    toast(`Exported ${items.length} card${items.length === 1 ? '' : 's'} for Anki`)
  } catch (error) {
    console.error(error)
    toast('Export failed')
  } finally {
    setBusy(false)
    render()
  }
}

export function refreshVocabPage() {
  render()
}

export function initVocabPage({ onBack, onVocabChanged, showToast }) {
  onChange = onVocabChanged
  toast = showToast

  $('vocabBackButton').addEventListener('click', onBack)

  for (const button of $('vocabFilter').querySelectorAll('button')) {
    button.addEventListener('click', () => {
      filter = button.dataset.filter
      limit = PAGE_SIZE
      for (const b of $('vocabFilter').querySelectorAll('button')) {
        b.classList.toggle('active', b === button)
      }
      render()
    })
  }
  $('vocabSearch').addEventListener('input', (e) => {
    query = e.target.value
    limit = PAGE_SIZE
    render()
  })
  $('vocabSort').addEventListener('change', (e) => {
    sort = e.target.value
    render()
  })
  $('vocabShowMore').addEventListener('click', () => {
    limit += PAGE_SIZE
    render()
  })

  // Row selection: click anywhere on a row
  $('vocabList').addEventListener('click', (e) => {
    const row = e.target.closest('.v-row')
    if (!row) return
    const id = row.dataset.id
    if (selected.has(id)) selected.delete(id)
    else selected.add(id)
    row.classList.toggle('selected', selected.has(id))
    row.querySelector('input').checked = selected.has(id)
    render()
  })
  $('vocabSelectAll').addEventListener('change', (e) => {
    const items = getVisibleItems()
    for (const item of items) {
      if (e.target.checked) selected.add(item.id)
      else selected.delete(item.id)
    }
    render()
  })

  $('fetchMeanings').addEventListener('click', async () => {
    if (busy) return
    const items = getVisibleItems().slice(0, limit)
    setBusy(true)
    try {
      const count = await fetchMeanings(items)
      toast(count ? `Looked up ${count} item${count === 1 ? '' : 's'}` : 'Meanings already loaded')
    } finally {
      setBusy(false)
      render()
    }
  })

  $('exportAll').addEventListener('click', () => exportItems(store.listVocab(), 'all'))
  $('exportWords').addEventListener('click', () =>
    exportItems(store.listVocab().filter((i) => i.type === 'word'), 'words'),
  )
  $('exportKanji').addEventListener('click', () =>
    exportItems(store.listVocab().filter((i) => i.type === 'kanji'), 'kanji'),
  )
  $('exportSelected').addEventListener('click', () =>
    exportItems(
      store.listVocab().filter((i) => selected.has(i.id)),
      'selected',
    ),
  )

  $('removeSelected').addEventListener('click', () => {
    if (!selected.size) return
    if (!confirm(`Remove ${selected.size} selected item(s) from your vocabulary?`))
      return
    store.removeVocab([...selected])
    selected.clear()
    render()
    onChange()
  })
}

/** Clear the selection (used after the vocabulary is wiped) */
export function resetVocabSelection() {
  selected.clear()
}
