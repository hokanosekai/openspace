// Which repos have a floor being built. A floor is born when, on a live patch, a repo shows up that the page did not know; a snapshot (page load, reconnect) only tells the page what exists.
export const BUILD_MS = 4000 // from the birth of a floor to the end of its construction

export type Born = { repo: string; end: number }

export class Births {
  private known = new Set<string>()
  private born = new Map<string, number>() // repo -> the clock time (mono) its construction ends

  // A snapshot: these repos exist, nothing is under construction.
  load(repos: Iterable<string>): void {
    this.known = new Set(repos)
    this.born.clear()
  }

  // The floors of a meta patch: a repo that has no floor any more (its last session is gone) is forgotten, so that it is built again when it comes back. The ones being built are kept.
  keep(floors: Iterable<string>): void {
    const keep = new Set(floors)
    for (const r of [...this.known]) if (!keep.has(r) && !this.born.has(r)) this.known.delete(r)
  }

  // The repos of a live patch (the floors of a meta patch, the repo of a session patch). Returns the ones that are new: their construction starts now.
  see(repos: Iterable<string>, mono: number): string[] {
    const fresh: string[] = []
    for (const r of repos) {
      if (r === '' || this.known.has(r)) continue
      this.known.add(r)
      this.born.set(r, mono + BUILD_MS)
      fresh.push(r)
    }
    return fresh
  }

  // The floors being built at this time.
  active(mono: number): Born[] {
    const out: Born[] = []
    for (const [repo, end] of [...this.born]) {
      if (end <= mono) this.born.delete(repo)
      else out.push({ repo, end })
    }
    return out
  }
}
