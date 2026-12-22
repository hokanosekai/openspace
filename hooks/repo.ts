// The repo of a session: the base name of the nearest ancestor of its folder that holds a .git (a folder in a clone, a file in a worktree).
import { lastSegment } from '../shared/redact'

const MAX_UP = 64

function parentOf(dir: string): string | null {
  const t = dir.length > 1 ? dir.replace(/[\\/]+$/, '') : dir
  const cut = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'))
  if (cut < 0) return null
  if (cut === 0) return t.length > 1 ? t.slice(0, 1) : null
  const up = t.slice(0, cut)
  return /^[A-Za-z]:$/.test(up) ? `${up}/` : up
}

const bare = (p: string): string => (p.length > 1 ? p.replace(/[\\/]+$/, '') : p)

// True when dir is the home folder (trailing slashes ignored). An empty home never matches.
export function isHome(dir: string, home: string): boolean {
  return home !== '' && bare(dir) === bare(home)
}

// The folder that holds the .git, null when there is none below the home folder.
// `exists` is `$.fs.exists`; a probe that rejects (refused path, missing API) counts as a miss.
// A .git at the home folder (a dotfiles repo) is not a session's repo: the walk stops there and the folder name stands in; cwd = home has no repo at all.
export async function repoRoot(exists: (path: string) => Promise<boolean>, cwd: string, home = ''): Promise<string | null> {
  let dir: string | null = cwd
  let steps = 0
  while (dir !== null && steps < MAX_UP) {
    if (isHome(dir, home)) return null
    let found = false
    try {
      found = await exists(`${dir.replace(/[\\/]+$/, '')}/.git`)
    } catch {
      found = false
    }
    if (found) return dir
    dir = parentOf(dir)
    steps++
  }
  return null
}

// The name of the repo: its root folder, else the session's folder, '' for the home folder.
export const nameOfRoot = (root: string | null, cwd: string, home = ''): string => (isHome(cwd, home) ? '' : (root && lastSegment(root)) || lastSegment(cwd))

export async function repoName(exists: (path: string) => Promise<boolean>, cwd: string, home = ''): Promise<string> {
  return nameOfRoot(await repoRoot(exists, cwd, home), cwd, home)
}
