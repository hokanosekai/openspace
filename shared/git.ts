// The branch of a repo, from the text of its .git files. No git command, no I/O: the mod and the adapters read the files their own way.
import { redact } from './redact'
import { BRANCH_MAX } from './wire'

// The branch a HEAD file names; the first 7 characters of the commit when it is detached.
export function branchOf(head: string): string | undefined {
  const line = head.trim()
  const ref = /^ref:\s*refs\/heads\/(\S+)$/.exec(line)?.[1]
  if (ref) return redact(ref, BRANCH_MAX)
  return /^[0-9a-f]{40,64}$/.test(line) ? line.slice(0, 7) : undefined
}

// In a worktree or a submodule .git is a file that names the real folder, sometimes relative to root.
export function gitDirOf(text: string, root: string): string | undefined {
  const dir = /^gitdir:\s*(.+)$/m.exec(text)?.[1]?.trim()
  if (!dir) return undefined
  return /^(?:[\\/]|[A-Za-z]:[\\/])/.test(dir) ? dir : `${root.replace(/[\\/]+$/, '')}/${dir}`
}
