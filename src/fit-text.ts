// GitHub rejects a release body over 125000 characters and a pull request or
// comment body over 65536 ("body is too long"), which failed the whole
// release or PR step for a large changeset. Keep whole lines from the start
// and say how many were left out.
export function fitText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text
  }
  const lines = text.split('\n')
  const notice = (omitted: number) =>
    `\n\n… ${omitted} more lines omitted (GitHub limits this text to ${maxLength} characters)`
  const budget = maxLength - notice(lines.length).length
  if (budget <= 0) {
    return text.slice(0, maxLength)
  }
  let length = 0
  let kept = 0
  for (const line of lines) {
    const next = length + (kept > 0 ? 1 : 0) + line.length
    if (next > budget) {
      break
    }
    length = next
    kept++
  }
  return `${lines.slice(0, kept).join('\n')}${notice(lines.length - kept)}`
}
