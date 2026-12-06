import { expect, test } from 'bun:test'
import { fitText } from '../fit-text'

test('fitText returns text within the limit unchanged', () => {
  expect(fitText('a\nb', 3)).toBe('a\nb')
  expect(fitText('', 0)).toBe('')
})

test('fitText keeps whole lines and reports how many were omitted', () => {
  const lines = Array.from({ length: 1000 }, (_, i) => `- note ${i}`)
  const text = lines.join('\n')
  const fitted = fitText(text, 500)
  expect(fitted.length).toBeLessThanOrEqual(500)
  const [kept, notice] = fitted.split('\n\n')
  const keptLines = kept.split('\n')
  expect(keptLines).toEqual(lines.slice(0, keptLines.length))
  expect(notice).toBe(
    `… ${1000 - keptLines.length} more lines omitted (GitHub limits this text to 500 characters)`,
  )
})

test('fitText fills the budget up to the last line that fits', () => {
  const text = `${'a'.repeat(10)}\n${'b'.repeat(10)}\n${'c'.repeat(200)}`
  const fitted = fitText(text, 100)
  expect(fitted).toBe(
    `${'a'.repeat(10)}\n${'b'.repeat(10)}\n\n… 1 more lines omitted (GitHub limits this text to 100 characters)`,
  )
})

test('fitText omits a first line longer than the budget', () => {
  const fitted = fitText(`${'x'.repeat(500)}\nshort`, 100)
  expect(fitted).toBe(
    '\n\n… 2 more lines omitted (GitHub limits this text to 100 characters)',
  )
})

test('fitText cuts the text when the limit cannot hold the notice', () => {
  expect(fitText('abcdefghij', 4)).toBe('abcd')
})
