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
  sakura: {
    label: 'Sakura',
    bg: '#fff0f5',
    surface: '#fffafc',
    text: '#3b1f2b',
    accent: '#e0568a',
    ok: '#3aa57a',
    bad: '#d6453d',
  },
  ocean: {
    label: 'Ocean',
    bg: '#e8f4f8',
    surface: '#f7fcfd',
    text: '#12303d',
    accent: '#1b8bb5',
    ok: '#1f9d73',
    bad: '#e0564d',
  },
  sunset: {
    label: 'Sunset',
    bg: '#fff1e6',
    surface: '#fffaf5',
    text: '#3a2013',
    accent: '#e8672a',
    ok: '#3b9c5a',
    bad: '#cf3b3b',
  },
  lavender: {
    label: 'Lavender',
    bg: '#f3effa',
    surface: '#fcfaff',
    text: '#272038',
    accent: '#7c5cd6',
    ok: '#2f9e72',
    bad: '#e0545f',
  },
  sand: {
    label: 'Sand',
    bg: '#f5efe3',
    surface: '#fffcf5',
    text: '#2d2619',
    accent: '#b0833a',
    ok: '#3f9a63',
    bad: '#cc4a3c',
  },
  mono: {
    label: 'Mono',
    bg: '#f2f2f2',
    surface: '#ffffff',
    text: '#161616',
    accent: '#333333',
    ok: '#2f9e62',
    bad: '#d64545',
  },
  mocha: {
    label: 'Mocha',
    bg: '#1e1814',
    surface: '#2a221c',
    text: '#f1e4d6',
    accent: '#d9a066',
    ok: '#8fc47a',
    bad: '#f0705f',
  },
  nord: {
    label: 'Nord',
    bg: '#2e3440',
    surface: '#3b4252',
    text: '#eceff4',
    accent: '#88c0d0',
    ok: '#a3be8c',
    bad: '#bf616a',
  },
  dracula: {
    label: 'Dracula',
    bg: '#1e1f29',
    surface: '#282a36',
    text: '#f8f8f2',
    accent: '#bd93f9',
    ok: '#50fa7b',
    bad: '#ff5555',
  },
  forest: {
    label: 'Forest',
    bg: '#0f1a14',
    surface: '#16251c',
    text: '#e3f0e6',
    accent: '#5fcf8a',
    ok: '#7ee2a8',
    bad: '#ff7b6b',
  },
  ember: {
    label: 'Ember',
    bg: '#1a0f0d',
    surface: '#251613',
    text: '#f6e6df',
    accent: '#ff7a3c',
    ok: '#6fd08c',
    bad: '#ff5560',
  },
  cyber: {
    label: 'Neon',
    bg: '#0a0612',
    surface: '#140c22',
    text: '#f1e9ff',
    accent: '#ff2fa3',
    ok: '#19f5c0',
    bad: '#ff5c5c',
  },
}

/** Quick accent-only swatches shown in settings */
export const ACCENT_SWATCHES = [
  '#b55151', '#e0568a', '#e8672a', '#e0a21b', '#5b8a3c', '#2f9e72',
  '#1b8bb5', '#4f7bf0', '#7c5cd6', '#bd93f9', '#ff2fa3', '#8a8a8a',
]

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
