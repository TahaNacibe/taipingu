// Android app support (Capacitor). Does nothing in a normal browser or in Electron.
//
// 1. Marks the page as `.is-app` so the stylesheet shows the game on small screens.
// 2. Bridges the on-screen keyboard to the game. The game listens for `keydown`
//    on the window, but soft keyboards often send composition events instead of
//    real key events, so a hidden text field captures what is typed and replays it
//    as ordinary keydown events.
// 3. Maps the Android back button onto the game's existing navigation.
//
// For testing in a desktop browser, open the page with `?app` at the end of the URL.

const isNative = !!window.Capacitor?.isNativePlatform?.()
const forced = new URLSearchParams(location.search).has('app')

if (isNative || forced) {
  document.documentElement.classList.add('is-app')
  const $ = (id) => document.getElementById(id)
  const view = () => document.body.dataset.view

  /** Replay a key on the window so the game's own keydown handler takes it */
  const press = (key, extra = {}) =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }))

  // SOFT KEYBOARD

  const SENTINEL = ' ' // lets us notice Backspace even when nothing was typed yet
  const field = document.createElement('input')
  Object.assign(field, { id: 'softKeys', type: 'text', value: SENTINEL })
  field.setAttribute('autocomplete', 'off')
  field.setAttribute('autocorrect', 'off')
  field.setAttribute('autocapitalize', 'none')
  field.setAttribute('spellcheck', 'false')
  field.setAttribute('enterkeyhint', 'done')
  field.setAttribute('aria-label', 'Typing input')
  document.body.append(field)

  const hint = document.createElement('button')
  hint.id = 'softKeysHint'
  hint.type = 'button'
  hint.textContent = 'Tap to type'
  hint.hidden = true
  document.body.append(hint)

  let prev = SENTINEL
  const reset = () => {
    field.value = SENTINEL
    prev = SENTINEL
    field.setSelectionRange(SENTINEL.length, SENTINEL.length)
  }

  // Real key events (hardware keyboards and keyboards that do not compose text)
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return // the window handler already sees this one
    const composing = e.isComposing || e.keyCode === 229 || e.key === 'Unidentified' || e.key === 'Process'
    if (composing) return // handled by the input event below
    e.preventDefault()
    e.stopPropagation()
    press(e.key, { shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey })
  })

  // Composed text from the on-screen keyboard
  field.addEventListener('input', (e) => {
    const now = field.value
    if (e.inputType === 'insertLineBreak') {
      press('Enter')
      reset()
      return
    }
    if (now.length < prev.length) {
      // Backspace: in this game it restarts the sentence, same as on desktop
      if (!e.isComposing || now.length < SENTINEL.length) press('Backspace')
      reset()
      return
    }
    let common = 0
    while (common < prev.length && prev[common] === now[common]) common++
    for (const ch of now.slice(common)) if (ch !== ' ' || common >= SENTINEL.length) press(ch)
    prev = now
    if (now.length > 24 && !e.isComposing) reset()
  })
  field.addEventListener('compositionend', () => setTimeout(reset, 0))

  // Show the keyboard when the player taps the play area, or the hint chip
  const focusField = () => {
    field.focus({ preventScroll: true })
    reset()
  }
  const inGame = () => view() === 'game' && $('summaryOverlay')?.hidden !== false
  const updateHint = () => {
    hint.hidden = !(inGame() && document.activeElement !== field)
  }
  hint.addEventListener('click', focusField)
  // Tapping the result banner is the same as pressing Enter (next sentence)
  $('resultBanner')?.addEventListener('click', () => press('Enter'))
  $('stage')?.addEventListener('click', () => inGame() && focusField())
  field.addEventListener('blur', () => setTimeout(updateHint, 50))
  field.addEventListener('focus', updateHint)
  new MutationObserver(() => {
    updateHint()
    if (!inGame()) field.blur()
  }).observe(document.body, { attributes: true, attributeFilter: ['data-view'] })
  new MutationObserver(updateHint).observe($('summaryOverlay'), { attributes: true, attributeFilter: ['hidden'] })

  // ANDROID BACK BUTTON

  const App = window.Capacitor?.Plugins?.App
  App?.addListener('backButton', () => {
    const drawerOpen = $('drawerBackdrop') && !$('drawerBackdrop').hidden
    const summaryOpen = $('summaryOverlay') && !$('summaryOverlay').hidden
    if (drawerOpen || summaryOpen || view() === 'stats' || view() === 'vocab') press('Escape')
    else if (view() === 'game') $('menuButton').click()
    else App.exitApp()
  })
}
