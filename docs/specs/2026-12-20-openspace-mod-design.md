# openspace : toutes les sessions Claude Code dans un openspace isométrique

Date : 2026-12-20. Statut : design validé, review 1 traitée (voir fin du document).

## But

Voir d'un coup d'œil, dans une page web, toutes les sessions Claude Code qui tournent sur la machine et leurs subagents, sous forme d'un openspace isométrique en pixel art : qui travaille, qui attend une permission, qui dort, qui vient d'arriver.

Rien d'existant ne couvre ça :
- flightdeck montre une seule session, dans son terminal ;
- crew tient un registre des sessions qu'il lance, sans vue d'activité ;
- les hooks de télémétrie de my-app envoient vers un service distant, pas une vue live locale.

## Périmètre

- Machine locale seulement : sessions interactives, `claude --bg`, crew, team, et leurs subagents. Pas de sessions distantes ni cloud.
- Lecture seule : la page ne pilote rien (pas de message, pas de permission, pas de lancement).
- Live seulement : état en mémoire, pas d'historique, pas de replay.

## Architecture

```
session A ─ mod openspace ─┐
session B ─ mod openspace ─┼─ POST /ingest ─► openspaced (127.0.0.1:7477) ─ SSE ─► page web
session C ─ mod openspace ─┘                   état en mémoire
```

Trois unités, chacune testable seule :
1. **Mod émetteur** (`hooks/`) : traduit les événements de la session en événements compacts, les envoie au démon. N'affiche rien.
2. **Démon `openspaced`** (`daemon/`) : agrège l'état de toutes les sessions, le sert en instantané et en flux SSE, sert la page.
3. **Page** (`web/`) : rend la pièce en Canvas 2D isométrique, panneau de détail en HTML.

## Emplacement

Le code est dans le repo public `hokanosekai/openspace` (checkout `~/ghq/github.com/hokanosekai/openspace`), entrée `"source": "./"`. Licence MIT, README en anglais. Spec, plan et spike restent dans ce repo privé.

```

  .claude-plugin/plugin.json
  hooks/        hooks.json, register.ts, map.ts, send.ts, redact.ts
  daemon/       server.ts, reduce.ts, sse.ts, token.ts, liveness.ts
  web/          index.html, main.ts, iso.ts, sprites.ts, panel.ts, path.ts
  install.sh    copie le démon et la page construite, écrit `openspaced` et l unit systemd --user
  tests/
```

## 0. Spike préalable (bloquant pour la suite)

Un mod jetable vérifie, dans une vraie session :
1. `$.http.fetch` vers `http://127.0.0.1:<port>` : autorisé ? capacité à déclarer ? appelable depuis un callback de `$.clock.every` (crew `hooks/status.ts:53` montre que `$.clock.every` existe et que `$` capturé y reste utilisable) ?
2. `$.fs.read` de `~/.claude/openspace/token` (le spike crew montre `~/.claude/sessions` lisible, `/proc` refusé).
3. Forme réelle des payloads : `tool.check` (champ `tool_use_id`, valeur de retour de `next`), `tool.call` (résultat, `deny`, entrée de `SendMessage`), `turn.complete` (`agentId`, `reason`), `session.end` (`reason`). Et surtout : le dialogue de permission a-t-il lieu avant `tool.call` ou pendant son `next` ? (flightdeck règle l attente après `next` ; si `tool.call` ne part qu après l accord, l attente se règle au début de l appel).

Replis décidés d'avance :
- fetch refusé : le mod écrit `~/.claude/openspace/spool/<pid>.jsonl` via `$.fs`, le démon suit ces fichiers et les tronque quand la session part. Même format d'événement ; le token devient inutile pour l'ingestion.
- lecture du token refusée : le token passe par l'option de plugin sensible `token` (`/plugin configure openspace`), que le démon affiche à son premier lancement.

## 1. Mod émetteur

### Identité

- Clé de session : `pid` (`CLAUDE_PID` de `$.process.hookEnv()`, comme crew `hooks/identity.ts:53`). Stable à travers `/clear` et `/resume`, contrairement au session id.
- `sid` (session id) : attribut, mis à jour par chaque événement.
- `epoch` : `$.clock.now()` au chargement du module. Change à chaque rechargement du mod.
- `seq` : compteur du module, repart à 0 avec l'epoch.

### Événements

Format sur le fil : `{ pid, sid, epoch, seq, kind, ...payload }`. L'heure de référence est celle du démon à la réception ; le mod n'envoie pas d'horodatage.

| Événement mod | `kind` | Payload |
|---|---|---|
| `session.start` | `session` | `cwdName` (dernier segment du cwd, redacté), `model`, `label` (nom crew/team si présent) |
| `turn.start` (boucle principale) | `turn` | `phase: start` |
| `turn.complete` sans `agentId` | `turn` | `phase: end`, `reason`, `costAdded` |
| `turn.step` | `step` | `agentId?` (absent pour la boucle principale), `ctxTokens`, `outTokens` |
| `agent.spawn`, après `await next(e)` (l'`agentId` n'existe qu'au retour) | `agent` | `phase: start`, `agentId`, `type`, `desc` (redactée, 80 caractères max), `model` |
| `turn.complete` avec `agentId` | `agent` | `phase: end`, `agentId`, `reason` |
| `tool.check` dont `next` répond `ask` | `perm` | `phase: ask`, `id` (= `tool_use_id`), `tool` |
| `tool.call` dont l'`id` a un `perm` en attente | `perm` | `phase: settled`, `id`, `denied: boolean` |
| `tool.call` | `tool` | `id`, `tool`, `agentId?`, `phase: start\|end` ; pour `SendMessage` seulement, `to` |
| `session.end` | `bye` | `reason` (`clear`, `exit`, autre) |
| `$.clock.every(15 s)` | `hb` | instantané (voir ci-dessous) |

`allow` et `deny` immédiats de `tool.check` ne produisent pas de `perm` : seul un `ask` met la session en attente.

Instantané `hb` : `agents` actifs (`agentId`, `type`, `desc`, `tool?`), `turnActive`, `pendingPerms` (liste d'`id`), `ctxTokens`, `cost`, `cwdName`, `model`, `label`. Le mod tient cet état en mémoire à partir des mêmes événements.

### Ce qui ne sort jamais du mod

Prompts, arguments d'outils, sorties d'outils, contenu de fichiers, chemin complet du cwd. Seule exception : le champ `to` de `SendMessage` (nom du destinataire, pas le message).

`redact.ts` passe `desc`, `cwdName`, `label` et `to` par le même traitement que flightdeck (`register.tsx:594`) : retrait des caractères de contrôle, masquage des motifs de secrets (clés, tokens, URL avec identifiants), troncature.

### Envoi

- Tampon en mémoire, vidé toutes les 250 ms par `$.clock.every` en un `POST http://127.0.0.1:<port>/ingest` (corps : tableau JSON, `Content-Type: application/json`, en-tête `X-Openspace-Token`).
- Démon injoignable : paquet jeté, pas de réessai, jamais de blocage de la session. Le `hb` suivant resynchronise le démon.
- Tampon borné à 500 événements, les plus anciens jetés au-delà.
- Compteur d'événements jetés dans `$.store` (survit au rechargement du module).
- Port lu dans la config du plugin (défaut 7477).

### Commande `/openspace`

Affiche l'état : démon joignable ou non, token lu ou non, événements jetés, et rappelle la commande `openspaced pair`. Elle n'affiche jamais le token ni l'URL d'appairage : la sortie d'une commande peut entrer dans le contexte du modèle.

## 2. Démon `openspaced`

### Stack

Bun, sans framework, un process. Installé par `install.sh` du mod : copie de `daemon/` et `shared/` dans `~/.local/share/openspace/`, page construite par `bun build` dans `dist/`, lanceur `~/.local/bin/openspaced` (`openspaced pair` affiche l URL d appairage), unit systemd `--user` `openspaced.service` générée avec le chemin réel de bun (pas un shim mise). Écoute sur `127.0.0.1:7477` (variable `OPENSPACE_PORT`).

### Routes

| Route | Rôle |
|---|---|
| `POST /ingest` | tableau d'événements, token exigé, répond 204 |
| `GET /pair?t=<token>` | pose le cookie de session de la page, redirige vers `/` |
| `GET /state` | instantané complet JSON (cookie exigé) |
| `GET /events` | flux SSE (cookie exigé) : `patch` par changement (`{ pid, session }` ou `{ pid, removed: true }`), `ping` toutes les 20 s |
| `GET /` et `/assets/*` | page et JS compilé (cookie exigé, sinon page « ouvre le lien donné par /openspace ») |

### Modèle d'état

```ts
type Status = 'working' | 'waiting_perm' | 'idle' | 'stale'
type Session = {
  pid: number; sid: string; epoch: number; lastSeq: number
  label: string; displayName: string; cwdName: string; model: string
  status: Status; seat: number | null
  agents: Map<string, Agent>
  tool?: string; ctxTokens: number; cost: number
  pendingPerms: Set<string>; turnActive: boolean
  lastSeen: number   // horloge du démon
  recent: RecentEvent[]   // 20 derniers, métadonnées seulement
}
type Agent = { id: string; type: string; desc: string; tool?: string; startedAt: number }
```

`reduce(state, event, now) → state` est une fonction pure. Le serveur appelle `reduce`, puis diffuse les sessions modifiées.

Règles :
- **Ordre** : `epoch` différent de celui connu : `lastSeq` remis à zéro, l'événement est accepté. Même epoch et `seq <= lastSeq` : ignoré. Les trous de `seq` sont normaux (paquets jetés).
- **Session inconnue** (démon redémarré, ou premier paquet perdu) : créée avec `displayName = "pid <n>"`, complétée par le prochain `session` ou `hb`.
- **`hb`** : remplace en bloc `agents`, `pendingPerms`, `turnActive`, `ctxTokens`, `cost`, et les champs d'identité s'ils sont présents. C'est la source de vérité ; les événements fins font bouger la pièce entre deux `hb`.
- **`turn` end** : `turnActive = false` et vide les outils du fil principal. Ne vide plus `pendingPerms` : un appel refusé ne revient jamais (spike), donc le mod émet `perm settled {denied: true}` pour les demandes du fil principal en fin de tour, et pour celles d'un subagent à sa fin ; le heartbeat resynchronise. Un subagent en arrière-plan peut survivre au tour principal. Limite acceptée : deux appels du même outil en parallèle dans un subagent peuvent garder l'étiquette jusqu'à la fin du subagent ou au heartbeat suivant.
- **`status`** : `waiting_perm` si `pendingPerms` non vide, sinon `working` si `turnActive`, sinon `idle`. `stale` posé seulement par le balayage, effacé par tout événement reçu.
- **`label` et `displayName`** : `label` reçu, sinon `cwdName`. `displayName` calculé une fois à la création (` #2` en cas de collision), jamais recalculé ensuite, même si l'autre session part.
- **`bye`** : `reason = clear` : la session reste (même pid, même siège), `agents` et `pendingPerms` vidés, `sid` mis à jour au prochain événement. Autre raison : session retirée.
- **Sièges** : premier siège libre à la création, gardé jusqu'au retrait. V1 : 12 sièges. Au-delà, `seat = null` et la session apparaît dans la liste « couloir » sous la pièce.
- **`SendMessage` `to`** : résolu contre `displayName`, `label`, puis `cwdName` des autres sessions. Sans correspondance : l'avion sort par la porte.

### Vivacité et cycle de vie

Balayage toutes les 5 s :
- **pid mort** (`process.kill(pid, 0)` échoue avec `ESRCH`) : session retirée tout de suite.
- **pid vivant, aucun événement depuis 60 s** (soit 4 `hb` manqués) : `stale`. Couvre un mod planté ou une session gelée, pas une simple attente de permission, puisque le `hb` continue pendant l'attente.
- **`stale` depuis 10 min** : session retirée.
- **Retour de veille** : si l'intervalle réel depuis le balayage précédent dépasse 30 s, le balayage ne fait que remettre `lastSeen = now` pour toutes les sessions (pas de retrait en masse au réveil).

### Sécurité

Modèle de menace : pages web malveillantes ouvertes dans le navigateur, autres utilisateurs locaux. Mesures :
- Écoute sur `127.0.0.1` seulement.
- **Token** : 32 octets aléatoires en hex, généré au premier lancement dans `~/.claude/openspace/token` (fichier 0600, dossier 0700). Comparaison à temps constant.
- **`/ingest`** : vérifié dans l'ordre, avant toute lecture du corps : `Host`, puis token (401), puis `Content-Type: application/json` exact (415, ce qui force une requête cross-origin en preflight, refusée faute de CORS), puis `Origin` absent ou refusé (403 si présent).
- **Page, `/state`, `/events`** : cookie `openspace=<secret de page>` `HttpOnly; SameSite=Strict; Path=/`, posé par `/pair?c=<code>`. Depuis la 0.9.1, le secret de page est dérivé du token (HMAC) et n'ouvre pas `/ingest`, car un cookie de `127.0.0.1` part vers tous ses ports ; le code vient de `POST /pair-code` (avec le token), sert une fois et dure 10 minutes. L'URL d'appairage est affichée par `openspaced pair` et par `install.sh`, dans le terminal de l'utilisateur seulement. Sans cookie valide : 401 (page d'aide pour `/`).
- **`Host`** : seuls `127.0.0.1:<port>` et `localhost:<port>`, sinon 421 (bloque le DNS rebinding).
- **En-têtes** : aucun CORS, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'` (polices servies en local), `Referrer-Policy: no-referrer`.
- **Limites** : corps de `/ingest` 256 Kio (413), 1000 événements par paquet, chaînes tronquées à nouveau côté démon.
- **Page** : texte inséré par `textContent` seulement, jamais de HTML construit à partir de données.

## 3. Rendu de la pièce

### Technique

Canvas 2D, TypeScript compilé par `bun build`, sans framework. Atlas de sprites unique généré au chargement. Zoom entier le plus grand qui fait tenir la pièce dans la fenêtre (×2 à ×4), recalculé au redimensionnement, `image-rendering: pixelated`. Tri de profondeur par `x + y` de la grille ; bulles, icônes d'état et avions dessinés dans une passe finale au-dessus de tout.

### Pièce

- Grille 13×13, cases 24×12 px (zoom 1), murs de 46 px, dalle de sol visible sur les bords avant.
- 12 bureaux en v1 (4 rangées de 3, chaque bureau sur 2 cases), une allée devant la porte, porte d'entrée sur le mur gauche, décor : étagère, plantes, machine à café, fenêtres, tableau de liens, tapis. La maquette montre une version réduite à 6 bureaux sur 10×9.
- La pièce occupe toute la page, centrée sur un fond sombre uni, comme une fenêtre de jeu. Interface en surimpression, en haut à gauche seulement : compteurs (sessions, subagents, permissions en attente), sessions du couloir, état du démon. Pas de légende.

### Personnages

- Session : avatar 14×26 px debout derrière son bureau (le bureau cache les jambes), écran décalé sur le côté pour laisser voir le visage. Couleur des cheveux, de la peau et du haut tirée d'un hash du `pid`. Étiquette `displayName` en HTML au-dessus.
- Subagent : avatar 10×16 px, mêmes couleurs que sa session, posé à côté du bureau. Accessoire selon le type : loupe (Explore), clé (builder), livre (researcher), aucun sinon.

### États visuels

| État | Rendu |
|---|---|
| `working` | bulle blanche avec l'icône de l'outil (Bash, Edit, Read, web, Grep, autre) |
| `waiting_perm` | main levée, bulle `!` orange |
| `idle` | « z » bleus qui montent |
| `stale` | avatar gris semi-transparent |
| arrivée / départ | marche depuis / vers la porte, plus court chemin sur la grille (BFS, bureaux comme obstacles) |
| `SendMessage` | avion en papier du bureau émetteur au destinataire ; sans destinataire, l'avion sort par la porte |

### Panneau de détail

Clic sur un avatar : la session est marquée (étiquette jaune, flèche au-dessus) et un panneau HTML flotte en haut à droite, par-dessus la pièce. Il affiche `displayName`, `cwdName`, modèle, statut et outil, coût, jauge de contexte, subagents avec leur outil, 20 derniers événements. Fermeture par son bouton, par Échap ou par un clic sur le sol. Sans sélection, pas de panneau.

### Connexion

Au chargement : `GET /state`, puis `EventSource('/events')`. Coupure SSE : bandeau « démon injoignable », reconnexion automatique, `GET /state` complet à la reconnexion.

## 4. Direction artistique

- Esthétique des hôtels sociaux isométriques en pixel art : projection 2:1, contours sombres épais, couleurs saturées, personnages à grosse tête, sol en dalles, murs à deux faces avec chapeau clair, fond de page sombre autour de la pièce, fenêtres d'interface à bord épais et barre de titre.
- Sprites originaux : aucun asset, logo, nom, personnage ou meuble repris d'un jeu existant.
- Sprites générés par le code : primitives isométriques (boîtes, polygones, lignes 2:1) et petits tableaux de pixels indexés sur la palette. Un PNG au même format peut remplacer l'atlas plus tard.
- Référence visuelle : la maquette (artifact « Openspace sessions, maquette ») et son générateur, à reprendre comme base de `web/sprites.ts`.

## Tests

- `reduce` : création, statuts, `perm` ask puis settled, `turn` end qui garde les permissions jusqu'au `perm settled`, subagents start/end, `hb` qui remplace, epoch qui change, doublon de `seq`, session inconnue, `bye` clear qui garde le siège, `bye` exit, sièges pleins (couloir), `displayName` stable, résolution de `to`.
- Balayage : pid mort, `stale` à 60 s, retrait à 10 min, retour de veille sans retrait.
- Démon (intégration) : faux mod qui POST, client SSE qui reçoit `patch` et `removed` ; 401 sans token, 415 mauvais type, 403 `Origin` étranger, 421 `Host` étranger, 413 corps trop gros ; `/state` sans cookie 401, avec cookie 200 ; `/pair` pose le cookie.
- Mod : `map.ts` pur (événement mod vers événement fil, aucune fuite d'argument sauf `to` de SendMessage), `redact.ts` sur des chaînes piégées.
- Page : `iso.ts` (projection et inverse) et `path.ts` (BFS) en pur ; rendu vérifié à l'œil.

## Ordre de livraison

1. Spike (section 0).
2. `reduce` + balayage + tests.
3. Serveur du démon, sécurité, SSE, tests d'intégration, unit systemd.
4. Mod émetteur.
5. Page : pièce fixe, avatars et états, panneau, déplacements, avions en papier.

## Hors périmètre (v1)

Sessions distantes ou cloud, actions depuis la page, historique et replay, lecture des transcripts, zoom manuel et déplacement de la caméra, pièce qui s'agrandit au-delà de 12 bureaux.

## Review 1 (2026-12-20) : décisions

| # | Retour | Décision |
|---|---|---|
| 1 | Pas de `loopId` dans l'API, `agentId` connu après `next` | Accepté : `agentId` lu sur `turn.step` / `turn.complete`, `agent` émis après `next` |
| 2 | Timers non prouvés | Levé : `$.clock.every` utilisé par crew (`hooks/status.ts:53`) ; appel de `$.http.fetch` depuis le callback vérifié au spike |
| 3 | Cycle de vie des permissions | Accepté : `ask` sur `tool.check`, réglé par `tool.call` (même `tool_use_id`), vidé en fin de tour |
| 4 | Session id instable (`/clear`) | Accepté : clé `pid`, `bye` avec `reason`, siège gardé sur `clear` |
| 5 | `seq` repart à 0 | Accepté : `epoch` par module, `lastSeq` remis à zéro au changement |
| 6 | Lecture du token peut-être refusée | Accepté : token sous `~/.claude/openspace/`, vérifié au spike, repli option de plugin sensible |
| 7 | GET non protégés, CSRF | Accepté : cookie posé par `/pair`, `Content-Type` strict, `Origin`, `nosniff`, CSP |
| 8 | Fusion `hb` et `stale` flous | Accepté : `hb` remplace en bloc ; vivacité par pid ; `stale` à 60 s seulement si pid vivant |
| 9 | `to` de SendMessage | Accepté : pris sur `tool.call`, résolu contre `displayName`, `label`, `cwdName`, sinon la porte |
| 10 | Suffixe ` #2` instable | Accepté : `displayName` figé à la création |
| 11 | Retrait en masse après veille | Accepté : balayage en retard = remise à jour de `lastSeen` seulement |
| 12 | Horloge de référence | Accepté : horloge du démon, plus d'horodatage côté mod |
| 13 | Fuites via `desc` / `cwdName` | Accepté : `redact.ts` sur le modèle de flightdeck |
| 14 | YAGNI | En partie : zoom/caméra et pièce extensible sortis de la v1 ; coût, contexte, événements récents et marche gardés (données déjà là, cœur de l'esthétique) |
| 15 | Compteur et tests manquants | Accepté : compteur dans `$.store`, tests `removed` et reprise ajoutés |
