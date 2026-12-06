import { createBody } from './create-body'
import { fitText } from './fit-text'
import type { ChangepackResultMap } from './types'

// GitHub's pull request and issue comment body limit.
const COMMENT_BODY_MAX_LENGTH = 65536

export function createContents(changepacks: ChangepackResultMap): string {
  return fitText(
    `# Changepacks\n${Object.values(changepacks).map(createBody).filter(Boolean).join('\n')}`,
    COMMENT_BODY_MAX_LENGTH,
  )
}
