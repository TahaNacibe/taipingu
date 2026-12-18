import fs from 'node:fs'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const tatoeba = path.resolve(here, '..')
const root = path.resolve(tatoeba, '../..')
const chunksDirectory = path.join(tatoeba, 'data', 'chunks')
const voicesDirectory = path.join(root, 'voices')
const limitArg = process.argv.find((argument) => argument.startsWith('--limit='))
const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : null

await mkdir(voicesDirectory, { recursive: true })

const ids = new Set()
for (const filename of fs.readdirSync(chunksDirectory)) {
  if (!filename.endsWith('.json')) continue
  for (const sentence of JSON.parse(fs.readFileSync(path.join(chunksDirectory, filename), 'utf8'))) {
    if (sentence.audio?.id) ids.add(String(sentence.audio.id))
  }
}

const pending = [...ids].filter((id) => !fs.existsSync(path.join(voicesDirectory, `${id}.mp3`)))
const toPull = limit ? pending.slice(0, limit) : pending
console.log(`Pulling ${toPull.length} of ${ids.size} voice recordings (already cached files are skipped).`)

async function download(url) {
  const response = await fetch(url)
  if (!response.ok) return null
  return Buffer.from(await response.arrayBuffer())
}

async function pullOne(id) {
  const urls = [
    `https://tatoeba.org/en/audio/download/${id}`,
    `https://api.tatoeba.org/unstable/audio/${id}/file`,
  ]
  for (const url of urls) {
    try {
      const data = await download(url)
      if (data?.length) {
        fs.writeFileSync(path.join(voicesDirectory, `${id}.mp3`), data)
        return
      }
    } catch {}
  }
  console.warn(`Voice ${id} could not be downloaded`)
}

for (let i = 0; i < toPull.length; i += 8) {
  await Promise.all(toPull.slice(i, i + 8).map(pullOne))
  console.log(`Downloaded ${Math.min(i + 8, toPull.length)} / ${toPull.length}`)
}
