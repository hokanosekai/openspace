# openspace: its own repo and marketplace

First of three projects that turn openspace into a standalone project:

1. Own repo and marketplace (this spec).
2. Shared event format: every session carries a machine and an agent.
3. Other agents (Codex, Antigravity), then several machines feeding one daemon.

This step moves code and docs. No behaviour change: the mod, the daemon and the page
work exactly as in 0.4.0.

## 1. The repo

- Name `hokanosekai/openspace`, public, checkout at `~/ghq/github.com/hokanosekai/openspace`.
- One repo for code and docs. No private twin.
- Nothing is created on GitHub and nothing is pushed before the user's explicit go.

### Layout

The plugin is the repo root, the same pattern as multi-host plugin repos (one manifest
per host at the root, all pointing at the same content).

```
openspace/
├── .claude-plugin/
│   ├── plugin.json        Claude Code mod
│   ├── marketplace.json   marketplace "openspace", one plugin, source "./"
│   └── types/             mod API types, as today
├── hooks/                 Claude Code hooks (event senders)
├── daemon/                openspaced
├── web/                   isometric page
├── shared/                code shared by hooks, daemon and web
├── tests/
├── docs/
│   ├── specs/
│   ├── plans/
│   └── spikes/
├── install.sh             installs the daemon, with or without Claude Code
├── tsconfig.json
├── README.md
└── LICENSE
```

- Relative imports (`../shared/...`) stay valid: the tree under `mods/openspace/`
  becomes the root unchanged.
- Later hosts get their own manifest next to `.claude-plugin/` if they support hooks,
  else an `adapters/` folder that reads their session files. Decided in project 3.

### History

- Code: `git filter-repo --subdirectory-filter mods/openspace` on a fresh clone of
  `claude-code-mods` (public). Keeps every openspace commit with its date and message.
- Docs: one commit `docs: specs, plans and spike from the mods repo` adds the
  openspace files from `claude-code-mods-private`:
  - `specs/2026-12-20-openspace-mod-design.md`
  - `specs/2026-12-20-openspace-v2-design.md`
  - `specs/2026-12-20-openspace-v3-visual-design.md`
  - `specs/2026-12-20-openspace-v4-design.md`
  - `specs/2026-12-21-openspace-own-repo-design.md` (this file)
  - `plans/2026-12-20-openspace-mod.md`
  - `plans/2026-12-20-openspace-v2.md`
  - `plans/2026-12-20-openspace-v3.md`
  - `plans/2026-12-20-openspace-v4.md`
  - `plans/2026-12-21-openspace-own-repo.md` (the plan for this spec)
  - `spikes/openspace.md`
- A second commit in `claude-code-mods-private` removes those files there.

### Privacy pass on the docs

The docs were written for a private repo. Before the docs commit:

- Grep for absolute home paths, host names, account names and emails, ticket ids
  and links, personal project names unrelated to openspace.
- Replace each hit with a generic example (`~/project`, `my-repo`) or drop the line.
- Paths relative to the old repo (`mods/openspace/...`, `claude-code-mods-public`)
  become paths in the new repo.
- Run gitleaks on the full history of the new repo afterwards.

## 2. Marketplace and manifest

- `.claude-plugin/marketplace.json`: name `openspace`, owner Hokanosekai, one plugin
  `openspace` with `source: "./"`, category `development`, the description from the
  current entry.
- `plugin.json`: version `0.5.0`, the rest unchanged.
- README install section:
  - `/plugin marketplace add hokanosekai/openspace`, then `/plugin install openspace@openspace`.
  - Daemon alone (no Claude Code on that machine): clone the repo, run `./install.sh`.

## 3. CI

`.github/workflows/ci.yml`, on push to `main` and on pull requests:

- `gitleaks`: full history, same pinned version as the mods repo.
- `validate`: `claude plugin validate .`.
- `test`: setup bun, `bun test daemon shared web`, `bunx tsc --noEmit -p .`, the page
  build from `install.sh` (`bun build web/main.ts --target browser`).

## 4. The mods repo

One commit in `claude-code-mods` (public), `chore: openspace moves to its own repo`:

- delete `mods/openspace/`;
- remove the `openspace` entry from `.claude-plugin/marketplace.json`;
- README: openspace leaves the mod list, one line points to `hokanosekai/openspace`.

No redirect entry: installs from `openspace@hokanosekai-mods` go away on the next
marketplace update, and the user reinstalls from the new marketplace.

## 5. The user's machine

- Add the `openspace` marketplace from the local checkout, like the other marketplaces.
- Uninstall `openspace@hokanosekai-mods`, install `openspace@openspace`.
- Run `install.sh` from the new checkout.
- Check: the daemon answers on `127.0.0.1:7477`, the page loads, live sessions show up.

## 6. Order

1. Build the new repo locally: filter-repo, docs commit after the privacy pass, layout
   and manifest changes, CI file, README.
2. Gates locally: tests, tsc, page build, `claude plugin test .`, `claude plugin validate .`,
   gitleaks.
3. User's go, then create the GitHub repo and push. Watch CI until done.
4. Switch the user's machine (section 5).
5. Commit and push the removal in `claude-code-mods` (user's go). Watch CI.
6. Commit the docs removal in `claude-code-mods-private`.

openspace is never missing: the new marketplace is live, and installed on the user's
machine (whose mods marketplace reads the local checkout directly), before the old
entry goes.

## 7. Success criteria

- `hokanosekai/openspace` holds the full openspace history plus the docs commit.
- The new repo's CI is green.
- `claude-code-mods` has no openspace left; its CI is green.
- The user's machine runs `openspace@openspace`, the daemon from the new checkout, and
  the page shows the live sessions.
- No absolute home path, host name or ticket id in the new repo's docs.
