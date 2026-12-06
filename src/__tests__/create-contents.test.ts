import { expect, test } from 'bun:test'
import { createContents } from '../create-contents'
import type { ChangepackResultMap } from '../types'

test('createContents generates header and combines multiple changepacks', () => {
  const changepacks: ChangepackResultMap = {
    'pkg/a': {
      logs: [{ type: 'Minor', note: 'feat A' }],
      version: '1.0.0',
      nextVersion: '1.1.0',
      name: 'a',
      path: 'packages/a/package.json',
      changed: false,
    },
    'pkg/b': {
      logs: [{ type: 'Patch', note: 'fix B' }],
      version: '2.0.0',
      nextVersion: '2.0.1',
      name: 'b',
      path: 'packages/b/package.json',
      changed: false,
    },
  }

  const contents = createContents(changepacks)

  expect(contents).toContain('# Changepacks')
  expect(contents).toContain('## a@1.0.0 → 1.1.0')
  expect(contents).toContain('feat A')
  expect(contents).toContain('## b@2.0.0 → 2.0.1')
  expect(contents).toContain('fix B')
})

test('createContents filters out empty changepacks', () => {
  const changepacks: ChangepackResultMap = {
    'pkg/a': {
      logs: [{ type: 'Minor', note: 'feat A' }],
      version: '1.0.0',
      nextVersion: '1.1.0',
      name: 'a',
      path: 'packages/a/package.json',
      changed: false,
    },
    'pkg/b': {
      logs: [],
      version: '1.0.0',
      nextVersion: null,
      name: 'b',
      path: 'packages/b/package.json',
      changed: false,
    },
  }

  const contents = createContents(changepacks)

  expect(contents).toContain('# Changepacks')
  expect(contents).toContain('## a@1.0.0 → 1.1.0')
  expect(contents).not.toContain('## b@')
})

test('createContents returns only header when all changepacks are empty', () => {
  const changepacks: ChangepackResultMap = {
    'pkg/a': {
      logs: [],
      version: '1.0.0',
      nextVersion: null,
      name: 'a',
      path: 'packages/a/package.json',
      changed: false,
    },
    'pkg/b': {
      logs: [],
      version: '1.0.0',
      nextVersion: null,
      name: 'b',
      path: 'packages/b/package.json',
      changed: false,
    },
  }

  const contents = createContents(changepacks)

  expect(contents).toBe('# Changepacks\n')
})

test('createContents handles empty changepacks object', () => {
  const changepacks: ChangepackResultMap = {}

  const contents = createContents(changepacks)

  expect(contents).toBe('# Changepacks\n')
})

test('createContents fits many packages within the GitHub comment body limit', () => {
  const logs = Array.from({ length: 200 }, (_, i) => ({
    type: 'Patch' as const,
    note: `fix ${i} ${'x'.repeat(300)}`,
  }))
  const changepacks = Object.fromEntries(
    Array.from({ length: 3 }, (_, i) => [
      `packages/${i}/package.json`,
      {
        logs,
        version: '1.0.0',
        nextVersion: '1.0.1',
        name: `pkg-${i}`,
        path: `packages/${i}/package.json`,
        changed: false,
      },
    ]),
  )
  const contents = createContents(changepacks)
  expect(contents.length).toBeLessThanOrEqual(65536)
  expect(contents).toStartWith('# Changepacks\n## pkg-0@1.0.0 → 1.0.1')
  expect(contents).toContain('more lines omitted')
})
