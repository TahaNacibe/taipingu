import { expect, test } from 'bun:test'
import { verdictFor } from './verdict.js'

test('verdict rules', () => {
  expect(verdictFor({ mistakes: 0 })).toBe('correct')
  expect(verdictFor({ mistakes: 3 })).toBe('incorrect')
  expect(verdictFor({ mistakes: 0, timedOut: true })).toBe('incorrect')
  expect(verdictFor({ mistakes: 0, gaveUp: true })).toBe('incorrect')
})
