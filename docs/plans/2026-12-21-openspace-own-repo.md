# openspace own repo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move openspace out of `claude-code-mods` into its own public repo `hokanosekai/openspace`, with its history, its docs, its own marketplace and CI, then switch the user's machine to it and remove openspace from the mods repo.

**Architecture:** `git filter-repo --subdirectory-filter mods/openspace` turns the openspace subtree of the mods repo into the root of a new repo, so every relative import stays valid. The plugin is the repo root; `.claude-plugin/marketplace.json` lists it with `source: "./"`. Docs come over in one commit after a privacy pass. No code behaviour changes.

**Tech Stack:** git, git-filter-repo, Bun (tests, page build), TypeScript (`tsc --noEmit`), Claude Code plugin CLI (`claude plugin test|validate|marketplace|install`), GitHub Actions, gitleaks, gh.

**Spec:** `docs/specs/2026-12-21-openspace-own-repo-design.md`.

---

## Paths

| Name | Path |
|---|---|
| NEW | `~/ghq/github.com/hokanosekai/openspace` (to create) |
| MODS | `~/ghq/github.com/hokanosekai/claude-code-mods-public` (public, GitHub `hokanosekai/claude-code-mods`) |
| PRIV | `~/ghq/github.com/hokanosekai/claude-code-mods` (private, GitHub `hokanosekai/claude-code-mods-private`) |

Rules for every task:

- Conventional Commits, no ticket id, no trailer of any kind (no `Co-Authored-By`, no `Claude-Session`).
- Never push, never create a GitHub repo: Tasks 5 and 7 hold for the user's go.
- Gates run one at a time, never in a loop. Prefix `rtk` on `bun test`, `bunx tsc`, `git`, `ls`, `grep`.
- Use full literal paths, no `$(...)`, no shell variables.

## Gates (run from NEW unless a task says otherwise)

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk bun test daemon shared web
cd ~/ghq/github.com/hokanosekai/openspace && rtk bunx tsc --noEmit -p .
cd ~/ghq/github.com/hokanosekai/openspace && bun build web/main.ts --outdir <scratchpad>/os-dist --target browser --minify
cd ~/ghq/github.com/hokanosekai/openspace && claude plugin test .
cd ~/ghq/github.com/hokanosekai/openspace && claude plugin validate .
```

Baseline from the mods repo at `0fa634c`: 470 bun tests pass, tsc clean, 88 plugin tests pass, validate passes.

---

### Task 1: New repo with the openspace history

**Files:** all of NEW (created by the clone and the filter).

- [ ] **Step 1: Clone the mods repo into NEW**

```bash
git clone --no-local ~/ghq/github.com/hokanosekai/claude-code-mods-public ~/ghq/github.com/hokanosekai/openspace
```

Expected: `Cloning into '~/ghq/github.com/hokanosekai/openspace'...`, done.

- [ ] **Step 2: Keep only `mods/openspace`, as the root**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && git filter-repo --subdirectory-filter mods/openspace
```

Expected: ends with `Completely finished after ...`. filter-repo removes the `origin` remote on its own.

- [ ] **Step 3: Check the result**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk ls -a . && rtk git remote -v && rtk git log --oneline -n 3 && git rev-list --count HEAD
```

Expected:
- root holds `.claude-plugin/`, `daemon/`, `hooks/`, `shared/`, `web/`, `tests/`, `install.sh`, `README.md`, `LICENSE`, `tsconfig.json` (and `dist/` only if it was tracked);
- no remote;
- top commit is `fix(openspace): keep walkers walking on reconnect, test renumber collisions`;
- a commit count of about 50 (every mods commit that touched `mods/openspace`).

- [ ] **Step 4: Run all five gates**

Expected: same numbers as the baseline (470, clean, build ok, 88, passed). Nothing to commit: the tree is byte-identical to `mods/openspace` at `0fa634c`.

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk git status -s
```

Expected: empty. If the build step wrote into the repo, it did not (outdir is the scratchpad).

---

### Task 2: Marketplace, manifest, README

**Files:**
- Create: `NEW/.claude-plugin/marketplace.json`
- Modify: `NEW/.claude-plugin/plugin.json` (version)
- Modify: `NEW/README.md` (install section, uninstall line)

- [ ] **Step 1: Create the marketplace**

`~/ghq/github.com/hokanosekai/openspace/.claude-plugin/marketplace.json`:

```json
{
  "name": "openspace",
  "owner": {
    "name": "Hokanosekai"
  },
  "plugins": [
    {
      "name": "openspace",
      "source": "./",
      "description": "Live isometric office of your local Claude Code sessions and subagents.",
      "category": "development"
    }
  ]
}
```

- [ ] **Step 2: Bump the version to 0.5.0**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && jq '.version = "0.5.0"' .claude-plugin/plugin.json > <scratchpad>/plugin.json && mv <scratchpad>/plugin.json .claude-plugin/plugin.json && jq -r .version .claude-plugin/plugin.json
```

Expected: `0.5.0`. Check with `rtk git diff` that only the version line changed (jq keeps key order; indentation must stay two spaces).

- [ ] **Step 3: Rewrite the README install section**

In `README.md`, replace the block that starts at `## Install` and ends before the paragraph starting with `` `CLAUDE_CONFIG_DIR` and `OPENSPACE_PORT` `` with:

````markdown
## Install

Requires Claude Code 2.1.339 or later. The mods API can change between releases.

```
/plugin marketplace add hokanosekai/openspace
/plugin install openspace@openspace
```

The shell equivalents are `claude plugin marketplace add hokanosekai/openspace` and `claude plugin install openspace@openspace`.

Then install the daemon. It needs Bun (found through `mise which bun`, then `PATH`) and systemd `--user`:

```
bash ~/.claude/plugins/cache/openspace/openspace/<version>/install.sh
```

On a machine without Claude Code, clone the repo and run `./install.sh` from it.

The script copies the daemon, builds the page into `~/.local/share/openspace`, writes `~/.local/bin/openspaced` and a user unit, starts it, and prints a pairing link. Open that link once in your browser. Run the script again after a mod update or a Bun upgrade.
````

Then search the rest of the README for the old marketplace name and fix each hit:

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk grep -n -E 'hokanosekai-mods|claude-code-mods|mods/openspace' README.md
```

Expected after the fix: no output. The uninstall line becomes `/plugin uninstall openspace@openspace`.

- [ ] **Step 4: Validate**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && claude plugin validate .
```

Expected: validation passed for the marketplace and the plugin.

- [ ] **Step 5: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk git add .claude-plugin/marketplace.json .claude-plugin/plugin.json README.md && rtk git commit -m "build: own marketplace at the repo root, version 0.5.0"
```

---

### Task 3: CI

**Files:**
- Create: `NEW/.github/workflows/ci.yml`

- [ ] **Step 1: Write the workflow**

`~/ghq/github.com/hokanosekai/openspace/.github/workflows/ci.yml`:

```yaml
name: ci

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

env:
  GITLEAKS_VERSION: 8.30.1

jobs:
  gitleaks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - name: Install gitleaks
        run: |
          curl -sSfL "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" | sudo tar -xz -C /usr/local/bin gitleaks
      - name: Scan full history
        run: gitleaks git . --no-banner --redact

  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm i -g @anthropic-ai/claude-code
      - name: Validate marketplace and plugin
        run: claude plugin validate .

  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: oven-sh/setup-bun@v2
      - name: Unit tests
        run: bun test daemon shared web
      - name: Typecheck
        run: bunx tsc --noEmit -p .
      - name: Page build
        run: bun build web/main.ts --outdir dist-ci --target browser --minify
```

The first two jobs are copied from the mods repo CI (`MODS/.github/workflows/ci.yml`); keep the same action versions as that file if they differ from the above.

- [ ] **Step 2: Lint the YAML**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && command -v actionlint && actionlint .github/workflows/ci.yml || echo "actionlint missing, check by eye"
```

Expected: no findings, or the fallback line (then re-read the file once for indentation).

- [ ] **Step 3: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk git add .github/workflows/ci.yml && rtk git commit -m "ci: gitleaks, plugin validation, tests, typecheck and page build"
```

---

### Task 4: Docs, after a privacy pass

**Files:**
- Create: `NEW/docs/specs/` (5 files), `NEW/docs/plans/` (5 files), `NEW/docs/spikes/openspace.md`

Sources in PRIV:

```
docs/specs/2026-12-20-openspace-mod-design.md
docs/specs/2026-12-20-openspace-v2-design.md
docs/specs/2026-12-20-openspace-v3-visual-design.md
docs/specs/2026-12-20-openspace-v4-design.md
docs/specs/2026-12-21-openspace-own-repo-design.md
docs/plans/2026-12-20-openspace-mod.md
docs/plans/2026-12-20-openspace-v2.md
docs/plans/2026-12-20-openspace-v3.md
docs/plans/2026-12-20-openspace-v4.md
docs/plans/2026-12-21-openspace-own-repo.md
docs/spikes/openspace.md
```

- [ ] **Step 1: Copy the 11 files**

```bash
mkdir -p ~/ghq/github.com/hokanosekai/openspace/docs/specs ~/ghq/github.com/hokanosekai/openspace/docs/plans ~/ghq/github.com/hokanosekai/openspace/docs/spikes
cp ~/ghq/github.com/hokanosekai/claude-code-mods/docs/specs/*openspace* ~/ghq/github.com/hokanosekai/openspace/docs/specs/
cp ~/ghq/github.com/hokanosekai/claude-code-mods/docs/plans/*openspace* ~/ghq/github.com/hokanosekai/openspace/docs/plans/
cp ~/ghq/github.com/hokanosekai/claude-code-mods/docs/spikes/openspace.md ~/ghq/github.com/hokanosekai/openspace/docs/spikes/
rtk ls ~/ghq/github.com/hokanosekai/openspace/docs/specs ~/ghq/github.com/hokanosekai/openspace/docs/plans ~/ghq/github.com/hokanosekai/openspace/docs/spikes
```

Expected: 5 + 5 + 1 files.

- [ ] **Step 2: List the privacy hits**

The controller writes the pattern list (user name, host names, ticket tracker host, email domain, school, personal project names) to a scratchpad file outside every repo, so the names never land in a committed file, this plan included:
`<scratchpad>/privacy-patterns.txt`, one extended regex per line, case-insensitive.

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk grep -n -i -E -f <scratchpad>/privacy-patterns.txt docs
```

`hokanosekai` alone (the public GitHub handle) is fine and is not in the list.

- [ ] **Step 3: Fix every hit**

Replacement rules:

| Hit | Becomes |
|---|---|
| absolute home path (`<home>/...`) | `~/...` form, or the path inside the repo |
| scratchpad path (`<tmp-dir>/claude-<uid>/...`) | `<scratchpad>/...` |
| host names | `machine-a`, `machine-b` |
| ticket ids and ticket tracker links | drop |
| emails, school name | drop |
| personal project names used as examples | `my-app`, `other-app` |
| Claude session links | drop |

Then the old-repo paths:

| Hit | Becomes |
|---|---|
| `mods/openspace/` | repo-root path (drop the prefix) |
| `claude-code-mods-public` on `main` | `this repo` |
| `claude-code-mods` mentioned as where the code lives | `hokanosekai/openspace` |

Edit with the Edit tool, one hit at a time. Do not reword anything else: the docs are history.

- [ ] **Step 4: Re-run the grep**

Same command as Step 2. Expected: no output. Then:

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk grep -n -E 'mods/openspace|claude-code-mods-public' docs
```

Expected: no output, except the own-repo spec and plan, which name the old repos on purpose (the move itself). Leave those.

- [ ] **Step 5: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && rtk git add docs && rtk git commit -m "docs: specs, plans and spike from the mods repo"
```

- [ ] **Step 6: gitleaks on the whole history**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && gitleaks git . --no-banner --redact
```

Expected: `no leaks found`.

- [ ] **Step 7: All five gates once more**

Expected: baseline numbers.

---

### Task 5: Publish the new repo (user's go required)

Controller task, not for an implementer subagent.

- [ ] **Step 1: Ask the user**

"Je crée le repo public hokanosekai/openspace sur GitHub et je pousse main ?"

- [ ] **Step 2: Create and push (after the yes)**

```bash
cd ~/ghq/github.com/hokanosekai/openspace && gh repo create hokanosekai/openspace --public --description "Live isometric office of your Claude Code sessions and subagents." --source . --remote origin --push
```

- [ ] **Step 3: Watch CI until done**

Full SHA from `git rev-parse HEAD`, then poll `gh run list --repo hokanosekai/openspace --json databaseId,headSha,status,conclusion,workflowName` filtered on that SHA with jq, through Monitor. Expected: `ci` success. A red job: fix in NEW, gates, commit, push (same go covers fix pushes to this new repo), watch again.

---

### Task 6: Switch the user's machine

Controller task.

- [ ] **Step 1: Add the marketplace from the local checkout**

```bash
claude plugin marketplace add ~/ghq/github.com/hokanosekai/openspace
```

Expected: marketplace `openspace` added (directory source).

- [ ] **Step 2: Swap the plugin**

```bash
claude plugin uninstall openspace@hokanosekai-mods && claude plugin install openspace@openspace
```

Expected: both succeed; `jq '.enabledPlugins | with_entries(select(.key|test("openspace")))' ~/.claude/settings.json` shows only `openspace@openspace`.

- [ ] **Step 3: Reinstall the daemon from NEW**

```bash
bash ~/ghq/github.com/hokanosekai/openspace/install.sh
```

Expected: build ok, unit restarted, pairing link printed. Do not paste the link (it carries the token) in chat or logs.

- [ ] **Step 4: Check**

```bash
systemctl --user is-active openspaced && curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:7477/
```

Expected: `active` then `200`. Then ask the user to run `/reload-plugins` and open the page: live sessions show up.

---

### Task 7: Remove openspace from the mods repo (user's go required for the push)

**Files (in MODS):**
- Delete: `mods/openspace/`
- Modify: `.claude-plugin/marketplace.json`
- Modify: `README.md`

- [ ] **Step 1: Delete the mod**

```bash
cd ~/ghq/github.com/hokanosekai/claude-code-mods-public && rtk git rm -r -q mods/openspace
```

- [ ] **Step 2: Drop the marketplace entry**

```bash
cd ~/ghq/github.com/hokanosekai/claude-code-mods-public && jq '.plugins |= map(select(.name != "openspace"))' .claude-plugin/marketplace.json > <scratchpad>/marketplace.json && mv <scratchpad>/marketplace.json .claude-plugin/marketplace.json && jq -r '.plugins[].name' .claude-plugin/marketplace.json
```

Expected: better-line, account-switch, remind, android-adb, bambu, crew. `rtk git diff .claude-plugin/marketplace.json` shows only the openspace entry removed.

- [ ] **Step 3: README pointer**

In `README.md`, right after the Mods table (before `## Security`), add:

```markdown
openspace (live isometric office of your Claude Code sessions) moved to its own repo and marketplace: [hokanosekai/openspace](https://github.com/hokanosekai/openspace).
```

- [ ] **Step 4: Validate**

```bash
cd ~/ghq/github.com/hokanosekai/claude-code-mods-public && claude plugin validate .
```

Expected: passed.

- [ ] **Step 5: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/claude-code-mods-public && rtk git add -A .claude-plugin/marketplace.json README.md mods && rtk git commit -m "chore: openspace moves to its own repo"
```

- [ ] **Step 6: Push after the user's go, watch CI**

Ask: "Je pousse le retrait d'openspace sur main du repo public claude-code-mods ?" Then `rtk git push origin main` and watch `ci` on that SHA until done.

---

### Task 8: Remove the docs from the private repo

**Files (in PRIV):** delete the 11 files listed in Task 4.

- [ ] **Step 1: Delete**

```bash
cd ~/ghq/github.com/hokanosekai/claude-code-mods && rtk git rm -q docs/specs/2026-12-20-openspace-mod-design.md docs/specs/2026-12-20-openspace-v2-design.md docs/specs/2026-12-20-openspace-v3-visual-design.md docs/specs/2026-12-20-openspace-v4-design.md docs/specs/2026-12-21-openspace-own-repo-design.md docs/plans/2026-12-20-openspace-mod.md docs/plans/2026-12-20-openspace-v2.md docs/plans/2026-12-20-openspace-v3.md docs/plans/2026-12-20-openspace-v4.md docs/plans/2026-12-21-openspace-own-repo.md docs/spikes/openspace.md
```

- [ ] **Step 2: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/claude-code-mods && rtk git commit -m "docs: openspace docs move to the openspace repo"
```

Local only. The push of the private repo is asked together with Task 7's push.

---

## Done when

- `hokanosekai/openspace` on GitHub: full openspace history, the docs commit, green CI.
- `claude-code-mods`: no openspace left, green CI.
- User's machine: `openspace@openspace` enabled, daemon active from NEW, page shows live sessions.
- `rtk grep` from Task 4 Step 2 finds nothing in NEW's docs.
