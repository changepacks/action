import { setTimeout as sleep } from 'node:timers/promises'
import { getInput, info } from '@actions/core'
import { context, getOctokit } from '@actions/github'
import { describeError } from './describe-error'

/** How long to wait before each new attempt */
const RETRY_DELAYS = [2_000, 10_000]
/** The longest wait a `retry-after` header may ask for */
const MAX_DELAY = 60_000

export interface FinalizeReleaseInfo {
  readonly releaseId: number
  readonly tagName: string
  readonly makeLatest: boolean
}

export type FinalizeReleaseMap = Record<string, FinalizeReleaseInfo>

class InvalidFinalizeReleasesInputError extends Error {
  constructor() {
    super('Invalid finalize_releases input')
    this.name = 'InvalidFinalizeReleasesInputError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseFinalizeReleasesInput(input: string): FinalizeReleaseMap {
  let parsed: unknown
  try {
    parsed = JSON.parse(input)
  } catch {
    throw new InvalidFinalizeReleasesInputError()
  }

  if (!isRecord(parsed)) {
    throw new InvalidFinalizeReleasesInputError()
  }

  const releases: FinalizeReleaseMap = {}
  for (const [path, value] of Object.entries(parsed)) {
    if (
      !path ||
      !isRecord(value) ||
      !Number.isInteger(value.releaseId) ||
      typeof value.releaseId !== 'number' ||
      value.releaseId <= 0 ||
      typeof value.tagName !== 'string' ||
      !value.tagName ||
      typeof value.makeLatest !== 'boolean'
    ) {
      throw new InvalidFinalizeReleasesInputError()
    }
    releases[path] = {
      releaseId: value.releaseId,
      tagName: value.tagName,
      makeLatest: value.makeLatest,
    }
  }
  return releases
}

function responseHeader(error: unknown, name: string): string | undefined {
  const response = isRecord(error) ? error.response : undefined
  const headers = isRecord(response) ? response.headers : undefined
  const value = isRecord(headers) ? headers[name] : undefined
  return value === undefined ? undefined : String(value)
}

// GitHub answers a rate limit with 429, or with 403 and a header that tells
// it from a missing permission. A request that got no answer has status 500.
function isTransient(error: unknown): boolean {
  if (!isRecord(error) || typeof error.status !== 'number') {
    return false
  }
  return (
    error.status >= 500 ||
    error.status === 429 ||
    (error.status === 403 &&
      (responseHeader(error, 'retry-after') !== undefined ||
        responseHeader(error, 'x-ratelimit-remaining') === '0'))
  )
}

function describeFailure(error: unknown): string {
  const requestId = responseHeader(error, 'x-github-request-id')
  return `${describeError(error).trim()}${requestId ? ` request ${requestId}` : ''}`
}

async function withRetry(
  tagName: string,
  request: () => Promise<unknown>,
  wait: (delay: number) => Promise<unknown>,
): Promise<void> {
  for (const delay of RETRY_DELAYS) {
    try {
      await request()
      return
    } catch (error: unknown) {
      if (!isTransient(error)) {
        throw error
      }
      const asked = Number(responseHeader(error, 'retry-after')) * 1_000 || 0
      const next = Math.min(Math.max(delay, asked), MAX_DELAY)
      info(
        `finalizing again in ${next / 1_000}s: ${tagName} ${describeFailure(error)}`,
      )
      await wait(next)
    }
  }
  await request()
}

// The packages are on the registry by now, so one release that fails must not
// leave the others as drafts.
export async function finalizeReleases(
  releases: FinalizeReleaseMap,
  wait: (delay: number) => Promise<unknown> = sleep,
): Promise<string[]> {
  const octokit = getOctokit(getInput('token'))
  const failures: string[] = []
  for (const release of Object.values(releases)) {
    info(`finalizing release: ${release.tagName}`)
    try {
      await withRetry(
        release.tagName,
        () =>
          octokit.rest.repos.updateRelease({
            ...context.repo,
            release_id: release.releaseId,
            draft: false,
            make_latest: release.makeLatest ? 'true' : 'false',
          }),
        wait,
      )
      info(`finalized release: ${release.tagName}`)
    } catch (error: unknown) {
      failures.push(`${release.tagName}: ${describeFailure(error)}`)
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `${failures.length} of ${Object.keys(releases).length} releases are still drafts\n${failures.join('\n')}`,
    )
  }
  return Object.keys(releases)
}
