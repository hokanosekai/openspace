// The name of an avatar, derived from the id of its session: "Camille Moreau". First names from several countries; the look is drawn apart, a name says nothing of it.
import { fnv1a } from './hash'

export const FIRST = [
  'Adele', 'Aiko', 'Alba', 'Alma', 'Amara', 'Amir', 'Anais', 'Anton', 'Arlo', 'Astrid',
  'Basile', 'Bianca', 'Bruno', 'Camille', 'Carlos', 'Celia', 'Chloe', 'Clara', 'Dario', 'Diego',
  'Elena', 'Elias', 'Elio', 'Emma', 'Enzo', 'Farah', 'Felix', 'Flora', 'Gabin', 'Greta',
  'Hana', 'Hugo', 'Ines', 'Ingrid', 'Iris', 'Isaac', 'Ivan', 'Jade', 'Jonas', 'Jules',
  'Kai', 'Karim', 'Kenji', 'Lara', 'Leila', 'Lena', 'Leo', 'Liam', 'Lina', 'Louis',
  'Lucia', 'Maeve', 'Malik', 'Marco', 'Marta', 'Mateo', 'Maya', 'Milo', 'Mina', 'Nadia',
  'Naomi', 'Nils', 'Noah', 'Nora', 'Olga', 'Omar', 'Oscar', 'Paola', 'Petra', 'Priya',
  'Rafael', 'Rosa', 'Samir', 'Selma', 'Sofia', 'Theo', 'Tomas', 'Vera', 'Yara', 'Zoe',
]
export const LAST = [
  'Abadi', 'Almeida', 'Andersen', 'Bakker', 'Barbier', 'Beaumont', 'Benali', 'Berger', 'Blanchard', 'Bonnet',
  'Boucher', 'Carter', 'Castillo', 'Chevalier', 'Collins', 'Costa', 'Diallo', 'Dubois', 'Dupont', 'Eriksen',
  'Evans', 'Fabre', 'Faure', 'Fernandez', 'Ferrari', 'Fischer', 'Fontaine', 'Foster', 'Garnier', 'Gautier',
  'Girard', 'Greco', 'Haddad', 'Hansen', 'Hayashi', 'Hoffman', 'Ito', 'Jansen', 'Jensen', 'Kaplan',
  'Keller', 'Kowalski', 'Kumar', 'Lambert', 'Laurent', 'Lefevre', 'Lindgren', 'Lopez', 'Mancini', 'Marchand',
  'Mendes', 'Mercier', 'Meyer', 'Moreau', 'Morel', 'Morgan', 'Murphy', 'Nakamura', 'Nguyen', 'Novak',
  'Okafor', 'Olsen', 'Ortega', 'Parker', 'Perrin', 'Petit', 'Ramos', 'Renard', 'Ricci', 'Rossi',
  'Roussel', 'Santos', 'Sato', 'Schmidt', 'Silva', 'Tanaka', 'Vasseur', 'Weber', 'Yilmaz', 'Zhang',
]

// The nth name of an id: the first one, then the same first name with the next surnames, then the next first name.
export function pseudoOf(sid: string, n = 0): string {
  const f = fnv1a(`a:${sid}`) + Math.floor(n / LAST.length)
  return `${FIRST[f % FIRST.length]} ${LAST[(fnv1a(`n:${sid}`) + n) % LAST.length]}`
}

export type Named = { id: number; sid: string; arrivedAt: number }

// Names are given once and kept while the session lives: the older of two sessions with the same name keeps it, the other takes another surname,
// and keeps that one when the older leaves.
export class Pseudos {
  private kept = new Map<number, { key: string; name: string }>()

  assign(sessions: Iterable<Named>): Map<number, string> {
    const list = [...sessions].sort((a, b) => a.arrivedAt - b.arrivedAt || a.id - b.id)
    const live = new Set(list.map((s) => s.id))
    for (const id of [...this.kept.keys()]) if (!live.has(id)) this.kept.delete(id)
    for (const s of list) {
      const key = s.sid || String(s.id)
      if (this.kept.get(s.id)?.key === key) continue
      this.kept.delete(s.id)
      const taken = new Set([...this.kept.values()].map((k) => k.name))
      let name = pseudoOf(key)
      for (let n = 1; taken.has(name); n++) name = pseudoOf(key, n)
      this.kept.set(s.id, { key, name })
    }
    return new Map([...this.kept].map(([id, k]) => [id, k.name]))
  }
}
