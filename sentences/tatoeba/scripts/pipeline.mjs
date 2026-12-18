import { mkdir, rm } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const tatoeba = path.resolve(here, '..')
const tmp = path.join(tatoeba, 'tmp')
const downloads = [
  ['jpn_transcriptions.tsv.bz2', 'https://downloads.tatoeba.org/exports/per_language/jpn/jpn_transcriptions.tsv.bz2'],
  ['sentences_with_audio.tar.bz2', 'https://downloads.tatoeba.org/exports/sentences_with_audio.tar.bz2'],
  ['links.tar.bz2', 'https://downloads.tatoeba.org/exports/links.tar.bz2'],
  ['sentences_detailed.tar.bz2', 'https://downloads.tatoeba.org/exports/sentences_detailed.tar.bz2'],
]

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...options,
  })
  if (result.status !== 0) {
    throw new Error(`${command} failed with exit code ${result.status}`)
  }
}

async function download(url, destination) {
  console.log(`Downloading ${url}`)
  run('curl', ['-L', '--fail', '--output', destination, url], { cwd: tatoeba })
}

async function pull() {
  await rm(tmp, { recursive: true, force: true })
  await mkdir(tmp, { recursive: true })
  for (const [filename, url] of downloads) await download(url, path.join(tmp, filename))

  run('tar', ['-xf', path.join(tmp, 'jpn_transcriptions.tsv.bz2'), '-C', tmp])
  run('tar', ['-xjf', path.join(tmp, 'sentences_with_audio.tar.bz2'), '-C', tmp])
  run('tar', ['-xjf', path.join(tmp, 'links.tar.bz2'), '-C', tmp])
  run('tar', ['-xjf', path.join(tmp, 'sentences_detailed.tar.bz2'), '-C', tmp])
}

function generate() {
  run(
    process.execPath,
    ['scripts/aggregate.mjs', tmp, path.join(tmp, 'aggregate.json')],
    { cwd: tatoeba },
  )
  run(
    process.execPath,
    ['scripts/generate.mjs', path.join(tmp, 'aggregate.json'), 'language-names.json', 'chunk-size.json', 'data'],
    { cwd: tatoeba },
  )
}

const command = process.argv[2]
if (command === 'pull') await pull()
else if (command === 'generate') generate()
else if (command === 'all') {
  await pull()
  generate()
} else {
  console.error('Usage: node pipeline.mjs <pull|generate|all>')
  process.exit(1)
}
