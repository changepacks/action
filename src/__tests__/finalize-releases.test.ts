import { expect, mock, test } from 'bun:test'

test('parseFinalizeReleasesInput parses release receipts', async () => {
  const { parseFinalizeReleasesInput } = await import('../finalize-releases')

  expect(
    parseFinalizeReleasesInput(
      JSON.stringify({
        'packages/a/package.json': {
          releaseId: 10,
          tagName: 'a(packages/a/package.json)@1.1.0',
          makeLatest: true,
        },
      }),
    ),
  ).toEqual({
    'packages/a/package.json': {
      releaseId: 10,
      tagName: 'a(packages/a/package.json)@1.1.0',
      makeLatest: true,
    },
  })
})

test('parseFinalizeReleasesInput rejects malformed release receipts', async () => {
  const { parseFinalizeReleasesInput } = await import('../finalize-releases')

  expect(() =>
    parseFinalizeReleasesInput(
      JSON.stringify({
        'packages/a/package.json': {
          releaseId: '10',
          tagName: 'a(packages/a/package.json)@1.1.0',
          makeLatest: true,
        },
      }),
    ),
  ).toThrow('Invalid finalize_releases input')
})

test('parseFinalizeReleasesInput rejects invalid JSON', async () => {
  const { parseFinalizeReleasesInput } = await import('../finalize-releases')

  expect(() => parseFinalizeReleasesInput('{')).toThrow(
    'Invalid finalize_releases input',
  )
})

test('parseFinalizeReleasesInput rejects non-object JSON', async () => {
  const { parseFinalizeReleasesInput } = await import('../finalize-releases')

  expect(() => parseFinalizeReleasesInput('[]')).toThrow(
    'Invalid finalize_releases input',
  )
})

test('finalizeReleases publishes drafts and sets the selected latest release', async () => {
  const originalCore = { ...(await import('@actions/core')) }
  const originalGithub = { ...(await import('@actions/github')) }

  const updateReleaseMock = mock(async () => ({ data: {} }))
  mock.module('@actions/core', () => ({
    getInput: mock((name: string) => (name === 'token' ? 'TOKEN' : '')),
    info: mock(),
  }))
  mock.module('@actions/github', () => ({
    context: { repo: { owner: 'acme', repo: 'widgets' } },
    getOctokit: mock(() => ({
      rest: { repos: { updateRelease: updateReleaseMock } },
    })),
  }))

  const { finalizeReleases } = await import('../finalize-releases')
  const result = await finalizeReleases({
    'packages/a/package.json': {
      releaseId: 10,
      tagName: 'a(packages/a/package.json)@1.1.0',
      makeLatest: true,
    },
    'packages/b/package.json': {
      releaseId: 20,
      tagName: 'b(packages/b/package.json)@2.0.1',
      makeLatest: false,
    },
  })

  expect(updateReleaseMock).toHaveBeenCalledWith({
    owner: 'acme',
    repo: 'widgets',
    release_id: 10,
    draft: false,
    make_latest: 'true',
  })
  expect(updateReleaseMock).toHaveBeenCalledWith({
    owner: 'acme',
    repo: 'widgets',
    release_id: 20,
    draft: false,
    make_latest: 'false',
  })
  expect(result).toEqual(['packages/a/package.json', 'packages/b/package.json'])

  mock.module('@actions/core', () => originalCore)
  mock.module('@actions/github', () => originalGithub)
})

async function finalizeWith(answers: Record<number, unknown[]>) {
  const originalCore = { ...(await import('@actions/core')) }
  const originalGithub = { ...(await import('@actions/github')) }
  const tried: number[] = []
  const waits: number[] = []
  const lines: string[] = []

  mock.module('@actions/core', () => ({
    getInput: mock(() => 'TOKEN'),
    info: mock((line: string) => lines.push(line)),
  }))
  mock.module('@actions/github', () => ({
    context: { repo: { owner: 'acme', repo: 'widgets' } },
    getOctokit: mock(() => ({
      rest: {
        repos: {
          updateRelease: mock(async ({ release_id }) => {
            tried.push(release_id)
            const answer = answers[release_id]?.shift()
            if (answer) throw answer
          }),
        },
      },
    })),
  }))

  const { finalizeReleases } = await import('../finalize-releases')
  const release = (releaseId: number, name: string) => ({
    releaseId,
    tagName: `${name}@1.0.0`,
    makeLatest: false,
  })
  const result = await finalizeReleases(
    { a: release(10, 'a'), b: release(20, 'b'), c: release(30, 'c') },
    async (delay) => waits.push(delay),
  ).catch((error: Error) => error.message)

  mock.module('@actions/core', () => originalCore)
  mock.module('@actions/github', () => originalGithub)
  return { result, tried, waits, lines }
}

const httpError = (
  status: number,
  message = '',
  headers: Record<string, string | number> = {},
) =>
  Object.assign(new Error(message), {
    name: 'HttpError',
    status,
    response: { headers },
  })

test('finalizeReleases tries a release again when GitHub does not answer well', async () => {
  const { result, tried, waits, lines } = await finalizeWith({
    20: [httpError(502, '', { 'x-github-request-id': 'AB:12' })],
  })

  expect(result).toEqual(['a', 'b', 'c'])
  expect(tried).toEqual([10, 20, 20, 30])
  expect(waits).toEqual([2_000])
  expect(lines).toContain(
    'finalizing again in 2s: b@1.0.0 (HTTP 502) request AB:12',
  )
})

test('finalizeReleases waits as long as a rate limit asks, up to a minute', async () => {
  const { result, waits } = await finalizeWith({
    10: [httpError(429, 'slow down', { 'retry-after': '30' })],
    20: [httpError(403, 'secondary rate limit', { 'retry-after': 3600 })],
    30: [httpError(403, 'rate limit', { 'x-ratelimit-remaining': '0' })],
  })

  expect(result).toEqual(['a', 'b', 'c'])
  expect(waits).toEqual([30_000, 60_000, 2_000])
})

test('finalizeReleases goes on with the other releases and names all that failed', async () => {
  const down = () => httpError(503, 'Unavailable')
  const { result, tried, waits } = await finalizeWith({
    10: [down(), down(), down()],
    20: [httpError(403, 'Resource not accessible by integration')],
  })

  expect(result).toBe(
    '2 of 3 releases are still drafts\na@1.0.0: Unavailable (HTTP 503)\nb@1.0.0: Resource not accessible by integration (HTTP 403)',
  )
  expect(tried).toEqual([10, 10, 10, 20, 30])
  expect(waits).toEqual([2_000, 10_000])
})

test('finalizeReleases does not repeat an error that is no answer of GitHub', async () => {
  const { result, tried } = await finalizeWith({ 10: [new Error('broken')] })

  expect(result).toBe('1 of 3 releases are still drafts\na@1.0.0: broken')
  expect(tried).toEqual([10, 20, 30])
})
