import { expect, test } from 'bun:test'
import { buildWords } from './wordBuilder.js'

test('segments Japanese words', () => {
  const words = buildWords('戻る。', [{ text: '戻る' }])
  expect(words[0].text).toBe('戻る')
})
