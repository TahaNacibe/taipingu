// Theme engine: every colour in the UI comes from these six CSS variables
// (--bg --surface --text --accent --ok --bad). Everything else in index.css
// is derived from them with color-mix(), so changing one picker re-skins the app.

export const COLOR_KEYS = ['bg', 'surface', 'text', 'accent', 'ok', 'bad']

export const COLOR_LABELS = {
  bg: 'Background',
  surface: 'Card',
  text: 'Text',
  accent: 'Accent',
  ok: 'Correct',
  bad: 'Incorrect',
}

export const PRESETS = {
  light: {
    label: 'Light',
    bg: '#fbf3f3',
    surface: '#ffffff',
    text: '#2f171e',
    accent: '#b55151',
    ok: '#2f9e62',
    bad: '#e5584f',
  },
  dark: {
    label: 'Dark',
    bg: '#121013',
    surface: '#1b171b',
    text: '#f2e7ea',
    accent: '#f09097',
    ok: '#52cf92',
    bad: '#ff6f66',
  },
  midnight: {
    label: 'Midnight',
    bg: '#0b1120',
    surface: '#131c2e',
    text: '#e6ecf7',
    accent: '#7fb2ff',
    ok: '#5fd3a0',
    bad: '#ff7a7a',
  },
  matcha: {
    label: 'Matcha',
    bg: '#eef3e6',
    surface: '#fafcf5',
    text: '#23301f',
    accent: '#5b8a3c',
    ok: '#2f9e62',
    bad: '#d9534f',
  },
}

export function systemPrefersDark() {
  return (
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-color-scheme: dark)').matches
  )
}

/** 'auto' follows the OS; otherwise one of PRESETS or 'custom' */
export function resolveThemeName(settings) {
  if (settings.theme === 'auto') return systemPrefersDark() ? 'dark' : 'light'
  if (settings.theme === 'custom' || PRESETS[settings.theme])
    return settings.theme
  return 'light'
}

export function resolveColors(settings) {
  const name = resolveThemeName(settings)
  const base = name === 'custom' ? PRESETS.light : PRESETS[name]
  const custom = name === 'custom' ? settings.customColors || {} : {}
  const colors = {}
  for (const key of COLOR_KEYS) colors[key] = custom[key] || base[key]
  return colors
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return [0, 0, 0]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Relative luminance, 0 (black) to 1 (white) */
export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function isDarkColors(colors) {
  return luminance(colors.bg) < 0.25
}

/** The preset the theme button should switch to */
export function oppositeThemeName(settings) {
  return isDarkColors(resolveColors(settings)) ? 'light' : 'dark'
}

export function applyTheme(settings) {
  const name = resolveThemeName(settings)
  const colors = resolveColors(settings)
  const root = document.documentElement
  for (const key of COLOR_KEYS) root.style.setProperty(`--${key}`, colors[key])
  root.style.setProperty(
    '--on-accent',
    luminance(colors.accent) > 0.45 ? '#1a1214' : '#ffffff',
  )
  root.style.colorScheme = isDarkColors(colors) ? 'dark' : 'light'
  root.dataset.theme = name
  const meta = document.getElementById('metaThemeColor')
  if (meta) meta.setAttribute('content', colors.surface)
  return { name, colors }
}
