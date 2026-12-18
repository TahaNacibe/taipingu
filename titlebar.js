// Custom window titlebar. Only visible inside the Electron app,
// where the native frame is removed (see electron/main.cjs).

const api = window.taipinguDesktop
const bar = document.querySelector('.tb-controls')

if (api && bar) {
  bar.hidden = false
  document.body.classList.add('is-electron')

  const setMaximized = (value) => document.body.classList.toggle('is-maximized', !!value)
  api.isMaximized().then(setMaximized)
  api.onMaximizeChange?.(setMaximized)

  document.getElementById('tbMin').addEventListener('click', () => api.minimize())
  document.getElementById('tbMax').addEventListener('click', () => api.maximize())
  document.getElementById('tbClose').addEventListener('click', () => api.close())
}
