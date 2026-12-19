// Collects the web app into ./www so Capacitor can bundle it into the Android APK.
// The game has no bundler: it is plain ES modules, so "building" is just copying
// the files the browser loads (and leaving out Electron, tests and data tooling).
//
//   node scripts/build-www.mjs
//
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'www')

/** Files and folders (relative to the repo root) that the app needs at runtime */
const include = [
  'index.html',
  'index.css',
  'favicon.png',
  'waves.webp',
  'fonts',
  'vendor',
  'sentences/tatoeba/api.js',
  'sentences/tatoeba/shared.mjs',
  'sentences/tatoeba/language-names.json',
  'sentences/tatoeba/chunk-size.json',
  'sentences/tatoeba/data',
  // every top-level script except tests
  ...readdirSync(root).filter((f) => /\.(m?js)$/.test(f) && !/\.test\./.test(f) && f !== 'serve.mjs'),
]

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

let files = 0
for (const rel of include) {
  const from = join(root, rel)
  if (!existsSync(from)) {
    console.warn(`skip (missing): ${rel}`)
    continue
  }
  cpSync(from, join(out, rel), {
    recursive: true,
    filter: (src) => !/(^|[\\/])(Makefile|\.DS_Store)$/.test(src),
  })
  files++
}

const size = (dir) =>
  readdirSync(dir, { withFileTypes: true }).reduce(
    (sum, e) => sum + (e.isDirectory() ? size(join(dir, e.name)) : statSync(join(dir, e.name)).size),
    0,
  )
console.log(`www/ ready: ${files} entries, ${(size(out) / 1e6).toFixed(1)} MB`)
