// Loads the sanitised hook recordings of tests/fixtures/agents for the specs. Not installed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Rec = { agent: string; event: string; ts: number; payload: Record<string, unknown> }

export const load = (name: 'codex' | 'antigravity'): Rec[] =>
  readFileSync(join(import.meta.dir, '..', 'tests', 'fixtures', 'agents', `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Rec)

// The first record of an event that satisfies the predicate; throws when the fixture has none, so a test never passes on nothing.
export function find(recs: Rec[], event: string, where: (p: Record<string, unknown>) => boolean = () => true): Rec {
  const r = recs.find((x) => x.event === event && where(x.payload))
  if (!r) throw new Error(`no ${event} record matches`)
  return r
}
