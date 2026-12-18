// Game-style lobby: mode list on the left, animated scene on the right.

const SVG_NS = 'http://www.w3.org/2000/svg'
const el = (name, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, name)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  return node
}

export const LOBBY_MODES = ['classic', 'weakness', 'speed', 'reverse']

function buildKeyboard() {
  const group = document.getElementById('keyboard')
  if (!group || group.childElementCount) return
  const rows = [10, 9, 7]
  const size = 38
  const gap = 8
  const startY = 196
  let index = 0
  rows.forEach((count, row) => {
    const width = count * size + (count - 1) * gap
    const x0 = 320 - width / 2 + (row === 1 ? 6 : row === 2 ? 16 : 0)
    for (let i = 0; i < count; i++) {
      const key = el('rect', {
        x: x0 + i * (size + gap),
        y: startY + row * (size + gap),
        width: size,
        height: size,
        rx: 9,
        class: 'key',
      })
      // pseudo-random but stable press timing
      key.style.setProperty('--d', `${-((index * 0.83) % 3.1).toFixed(2)}s`)
      group.append(key)
      index++
    }
  })
  const space = el('rect', {
    x: 320 - 110, y: startY + 3 * (size + gap), width: 220, height: size, rx: 9, class: 'key',
  })
  space.style.setProperty('--d', '-1.4s')
  group.append(space)
}

function buildTicks() {
  const group = document.querySelector('#lobbyScene .ticks')
  if (!group || group.childElementCount) return
  for (let i = 0; i < 12; i++) {
    const angle = (i * 30 * Math.PI) / 180
    const long = i % 3 === 0
    const r1 = long ? 64 : 70
    const r2 = 78
    group.append(
      el('line', {
        x1: 320 + Math.sin(angle) * r1,
        y1: 190 - Math.cos(angle) * r1,
        x2: 320 + Math.sin(angle) * r2,
        y2: 190 - Math.cos(angle) * r2,
        class: long ? 'tick long' : 'tick',
      }),
    )
  }
}

/**
 * @param {{ onStart: (mode: string) => void, isActive: () => boolean }} options
 */
export function initLobby({ onStart, isActive }) {
  buildKeyboard()
  buildTicks()

  const stage = document.getElementById('lobbyStage')
  const items = [...document.querySelectorAll('#modeList .mode-item')]
  const details = [...document.querySelectorAll('.detail-body')]
  const scenes = [...document.querySelectorAll('#lobbyScene .scene')]
  let selected = 'classic'

  function select(mode) {
    if (!LOBBY_MODES.includes(mode)) return
    selected = mode
    stage.dataset.mode = mode
    for (const item of items) item.classList.toggle('active', item.dataset.mode === mode)
    for (const d of details) d.hidden = d.dataset.detail !== mode
    for (const s of scenes) s.classList.toggle('active', s.dataset.scene === mode)
  }

  for (const item of items) {
    item.addEventListener('mouseenter', () => select(item.dataset.mode))
    item.addEventListener('focus', () => select(item.dataset.mode))
    item.addEventListener('click', () => onStart(item.dataset.mode))
  }
  document.getElementById('startButton').addEventListener('click', () => onStart(selected))

  addEventListener('keydown', (e) => {
    if (!isActive()) return
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    const tag = e.target?.tagName
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return
    e.preventDefault()
    const dir = e.key === 'ArrowDown' ? 1 : -1
    const next = LOBBY_MODES[(LOBBY_MODES.indexOf(selected) + dir + LOBBY_MODES.length) % LOBBY_MODES.length]
    select(next)
    items.find((i) => i.dataset.mode === next)?.focus({ preventScroll: true })
  })

  select(selected)
  return { select, getSelected: () => selected }
}
