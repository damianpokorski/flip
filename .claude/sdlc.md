# SDLC profile

Read by the shared SDLC skills. Headings are a contract — keep them, and write
`none` rather than deleting a line. Every command here must have been run and
seen to work.

**No deviations section belongs here.** Where this repo differs from a shared
default, the fields below carry the operational fact and CLAUDE.md's deviation
list is the authoritative record.

Verified 2026-12-27.

## Identity

- **Name:** flip
- **Scale:** solo
- **Repo:** github.com/damianpokorski/flip, **public** — verified against the
  API: `private=false`, `has_issues=false`. The board is private; the repo is
  not, which is the whole reason cards are draft issues.
- **Shape:** Shape B, monorepo server + web — Bun workspaces: SvelteKit static
  SPA (`apps/web`) over a Bun-native Elysia API (`apps/server`), one
  human-editable YAML store (`packages/store`), an Astro Starlight docs site
  (`apps/docs`) built from the repo-root `.articles/`, a boot-time
  `apps/bootstrap`, and `packages/config` + `packages/env`. The task runner is
  **`vp` (vite-plus)**, not mise tasks — `mise.toml` pins tools only (`bun`,
  `caddy`) plus one `dev` tmux convenience task.

## Commands

- **Check (full):** `bun run check-types && bun run lint && bun run test`.
  Verified 2026-12-27: types clean across 4 workspaces (svelte-check: 921 files,
  0 errors, 0 warnings), lint clean over 181 files, **333 tests pass, 0 fail**
  across 33 files (103 in `packages/store`, 230 in `apps/server`). `bun run test`
  also enforces the coverage gate — see **Coverage gate** under CI/CD.
  **`bun run check` is not the gate** — it is `biome check --write .` and
  rewrites the tree. Use `bun run lint` (`biome ci .`) when checking.
- **Types:** `bun run check-types` (`vp run -r check-types`)
- **Lint:** `bun run lint` (`biome ci .`, non-mutating)
- **Unit tests:** `bun run test` (`vp run -r test`; `bun test ./src --isolate`
  per workspace — the explicit `./`-prefixed path is deliberate, bare
  `bun test` can double-count files)
- **E2E:** `bun run test:e2e` — verified, **31 pass** (chromium project plus a
  Pixel 7 `mobile` project). Needs ports 3000/5173/8080/2019 free; this machine
  had 2019 taken by another tool, so the run needed `CADDY_ADMIN_PORT=12019`.
- **Visual regression:** `bun run test:e2e:visual` — verified, **10 pass**
  against the committed Linux baselines (same port caveat).
- **Run it:** `bun run dev` (`vp run -r --parallel dev`; `bun run dev:server` /
  `bun run dev:web` for one side, `mise run dev` for the tmux split). Verified
  indirectly: the Playwright `webServer` block runs `bun run dev` for `apps/web`
  and the server's own hot command, and both came up.
- **Release dry run:** `bun run release:dry` **needs a GitHub token in the
  environment** — bare, it fails `ENOGHTOKEN`, because
  `@semantic-release/github`'s `verifyConditions` wants `GH_TOKEN`/`GITHUB_TOKEN`
  and neither is set by default here. Re-verified 2026-12-28: with a token
  present it runs to completion — last tag `v1.12.0`, **22 commits since,
  classified `minor`, next version `1.13.0`**. CLAUDE.md documents the bare
  command without the token prerequisite.
- **Check (fast):** same
- **Gate covers:** every workspace via `vp run -r check-types` and `vp run -r test`, and Biome over the whole repo via `biome ci .`
- **Mutating look-alikes:** `bun run check` = `biome check --write .` (writes); the gate uses `bun run lint` = `biome ci .`

## Version control

- **Commit authority:** read-only
- **Never, regardless:** push, PR, merge, tag, release, branch delete, any
  remote-touching `gh` command. In this repo `git commit` itself is also off
  limits — CLAUDE.md bans it outright and `.claude/settings.json` denies it.
- **Attribution in commit messages:** none
- **Hooks:** `.vite-hooks/` via `vp`'s own git-hook dispatcher — `commit-msg`
  runs `bunx commitlint --edit "$1"`; `pre-commit` runs `bun run staged` and,
  when anything under `apps/web/` or `packages/` is staged, also
  `bun run test:e2e:visual` after refusing if 3000/5173/8080/2019 are busy.
- **Hook install:** `bun run hooks:setup` (`vp config`) — **not installed in
  this clone.** Verified: `git config core.hooksPath` is unset and `.git/hooks/`
  contains nothing but `*.sample`, so neither hook fires. `ci.yml` backstops the
  lint/type/test half; **nothing backstops `commit-msg`**, so a malformed
  subject only fails at semantic-release time.
- **Commitlint config:** `commitlint.config.js`,
  `@commitlint/config-conventional`, no scope enum. Verified by running it:
  `echo 'security(deck): harden input' | bunx commitlint` exits **1**
  (`type-enum`); `echo 'feat(services): add a thing' | bunx commitlint` exits
  **0**. Allowed types: build, chore, ci, docs, feat, fix, perf, refactor,
  revert, style, test.
- **Release automation:** semantic-release via `.releaserc.json`, run by a
  `release` job **inside `.github/workflows/ci.yml`** (line 147), gated on the
  `ci` job succeeding on a push to `main`; a `docker` job then builds and pushes
  `ghcr.io/damianpokorski/flip`. **There is no `release.yml`** — nothing in the repo
  names one any more; CLAUDE.md, `mise.toml` and `.github/dependabot.yml` each did
  until 2026-12-27. See **D-5**.
- **Commit scopes in use:** no enum — read the history rather than inventing
  one. What 52 commits actually used: web, ci, server, lint, deps, style,
  security, proxy, perf, config, workspaces, tooling, static, stability, sites,
  setup, services, readme, navigation, mobile, hotkeys, env, docs, coverage,
  claude, branding. Types used: feat, fix, chore, docs.
- **Hooks installed in THIS clone:** no; `.vite-hooks/` is committed but `core.hooksPath` is unset in this clone, run `bun run hooks:setup`
- **Format on write:** PostToolUse hook in `.claude/settings.json`

## CI/CD

- **CI workflow(s):** `ci.yml` and `dependabot-auto-merge.yml` — **those two,
  nothing else.** `ci.yml` is deliberately one workflow with six jobs: `ci`,
  `release`, `docker`, `changes`, `docs-build`, `docs-deploy`; its header
  comment says it merged what used to be three workflows. There is no
  `release.yml` and no `docs.yml`.
- **Coverage gate:** **90% lines per workspace, binding.** Both `apps/server` and
  `packages/store` set `coverageThreshold = { lines = 0.90, functions = 0.0 }` and run
  `--coverage` in their own `test` script, so `bun run test` — the gate — enforces it.
  Verified 2026-12-27: 333 tests pass with the threshold live (lowest per-file line
  coverage 96.63% in `packages/store`, 97.22% in `apps/server`). `functions` is
  reported but ungated for a measured bun:test reason, recorded in **D-6**.
- **Coverage reporting:** `bun run test:coverage`, though `bun run test` now reports
  too. Both `apps/server/bunfig.toml` and `packages/store/bunfig.toml` set
  `coverageReporter = ["text", "lcov"]` and a `coveragePathIgnorePatterns` excluding
  the other workspace's files, which are imported but gated where they live.
- **Dependabot:** `github-actions` (weekly, 7-day cooldown) and `bun` (weekly,
  5-day cooldown, 3 PR limit), minor/patch grouped separately from majors, with
  `vite` and `vite-plus` ignored because of the `overrides` alias.
- **Auto-merge:** minor/patch via `dependabot-auto-merge.yml`
- **Security scanning:** none. No infrastructure as code, so Checkov does not
  apply. Semgrep is a real candidate: a LAN-reachable Elysia API, an embedded
  Caddy proxy whose Caddyfile is generated from config values, and per-service
  header/cookie/query injection.
- **PR template:** `.github/pull_request_template.md`
- **Deploys on:** two, both from `ci.yml` on a push to `main` — the docs site to
  GitHub Pages via `docs-build`/`docs-deploy` (path-filtered by the `changes`
  job), and the container image to `ghcr.io` via `docker`, only after `release`
  publishes a version. The agent never fires one.
- **CI observed failing:** no (not yet observed on purpose)

## Data

- **Store:** one human-editable `config.yaml` under `DATA_DIR` (defaults to the
  repo-root `data/`, `/data` in the image), owned by `packages/store` through a
  single shared `YamlFile<CombinedConfig>` (`combined-file.ts`).
  `servicesStore`/`workspacesStore`/`configStore` are three facades over that
  one instance, not three files. Services nest under
  `workspaces[].services[]`; there is no `ws` foreign key and no `position`
  field on disk — workspace membership and ordering are implicit in the nesting.
- **Migration regime:** defaults + one-time transforms.
  `migrateLegacyConfigIfNeeded()` runs once before `ensureExists()` and folds a
  pre-single-file install's separate `services.yaml`/`workspaces.yaml` into the
  nested `config.yaml`, preserving per-entry comments by moving YAML nodes; it
  is a no-op afterwards. Everything else is zod `.default()`. No versioned
  migrations, and zod defaults cannot handle a field removal, rename or shape
  change.
- **Backfill on boot:** yes, top-level fields only — the combined file is
  constructed with `{ migrateNewDefaultsOnBoot: true }`, so `ensureExists()`
  backfills any newly-defaulted **top-level** field onto disk every boot. It
  does not walk into `workspaces[].services[]`; a new nested field applies
  in-memory only until the next write touches that entry.
- **Hand-editable:** yes — comments and ordering must survive a write; the
  `yaml` package's `Document` API is used for exactly that.
- **Schema self-test:** `defaults.ts`'s `DEFAULT_CONFIG_YAML` template is
  validated against `CombinedConfigSchema` by `YamlFile.ensureExists()` at boot,
  so a stale template or mismatched example value fails boot loudly. A new
  optional field must land in the schema and in that template's `# Fields:`
  block in the same change.

## Documentation

- **README audience:** consumers — what FLIP is, features, self-hosting,
  config reference
- **CONTRIBUTING:** yes — clone, run from source, project structure, scripts
  table
- **Docs site:** content in the repo-root `.articles/`
  (`01-getting-started`, `02-guides`, `03-concepts`, `04-reference`), built by
  `apps/docs` (Astro Starlight), published at
  https://damianpokorski.github.io/flip
- **Reference pages that mirror code:** `.articles/04-reference/01-config-yaml.md`
  (mirrors `packages/store/src/schemas/*` and `defaults.ts`),
  `02-environment-variables.md` (mirrors `packages/env`),
  `03-keyboard-shortcuts.md` (mirrors `/settings/shortcuts` and the global
  handlers in `+layout.svelte`), `04-troubleshooting.md`
- **Data model doc:** none — one YAML file. The shape is carried by the zod
  schemas in `packages/store/src/schemas/` and documented for users in
  `.articles/04-reference/01-config-yaml.md`.
- **Diagrams:** none

## Decision log

- **Path:** `docs/decisions.md`
- **ID format:** `D-N`
- **Amendments:** keep the ID, rewrite the text, add a dated line to the
  `Amendments` section at the bottom
- **Also settled in:** CLAUDE.md states the rules; the log holds why and what
  they cost. Created 2026-12-27 — before that, positions lived inline in
  CLAUDE.md with no IDs to cite.

## Board

- **Owner:** damianpokorski, user
- **Project number:** 2 — "@damianpokorski's Flip Kanban", private. Node id
  `PVT_kwHOAYkB3M4BxGfI`; **re-read it rather than trusting this line.**
- **Card type:** draft issues — verified, all 40 items are `DraftIssue`
- **Columns (Status):** Backlog, Backlog - Features, Backlog - Improvements,
  Done — **read from the live board 2026-12-27, in that order.** There is **no
  `In progress` column**. 40 cards: 3 Backlog, 2 Backlog - Features,
  12 Backlog - Improvements, 23 Done. Nothing in a "No Status" lane.
- **In-progress column:** no — in-flight work is a session todo list
- **Fields in use:** Status and Priority. Priority is `P0 | P1 | P2` and only
  5 of 40 cards have it set, all `P0`. **Size, Estimate, Start date and Target
  date exist on the board and are entirely unset** — they come from GitHub's
  default template.
- **Title prefixes:** `[Backend]`, `[Frontend]`, `[Infra]` — verified as the
  only three in use (15, 13 and 12 of 40). Capped at ~90 characters with the
  detail in the card body.
- **Create/retitle path:** `sdlc board` (create, set-status, body get/put); the MCP route is no longer used
- **Ready columns:** Backlog, Backlog - Features, Backlog - Improvements
- **Parked columns:** none

## Visual surface

- **Render command:** `bun run test:e2e:visual` — Playwright screenshots
  compared against committed baselines. `bun run docs:screenshots`
  (`playwright.showcase.config.ts`) renders the README/docs showcase stills and
  the hero video from the fixtures under `apps/web/e2e/showcase/`.
- **Review size:** what the suite actually captures — the Desktop Chrome preset
  (1280x720) for the `chromium` project and the Pixel 7 preset (412x915) for
  the `mobile` project. 10 committed baselines, named `*-chromium-linux.png`
  and `*-mobile-linux.png`; `maxDiffPixelRatio` is 0.02 to absorb font
  rasterization noise between machines.
- **Themes to check:** nine complete palettes, applied as `data-theme` on
  `<html>` and persisted as `theme` in `config.yaml`. Default
  `catppuccin-mocha`. Dark: catppuccin-mocha, rose-pine, tokyo-night, kanagawa,
  nord, dracula. Light: rose-pine-dawn, tokyo-night-light, kanagawa-lotus.
  **The baselines only cover the default** — the other eight are reviewed by eye.
- **Visual direction:** adopted from a separate design project
- **Component system:** tokens only — hand-rolled scoped `<style>` blocks, no
  Tailwind (removed outright), no component library, no icon library
- **Tokens:** `apps/web/src/styles/tokens/` — `colors.css`, `elevation.css`,
  `motion.css`, `radius.css`, `spacing.css`, `typography.css`, imported once
  from `app.css`

## Targets

- **Tiers:** phone and desktop — a single `matchMedia("(max-width: 720px)")`
  breakpoint (`appState.isMobile`), not a four-tier ladder
- **Reference viewports:** 1280x720 (Desktop Chrome preset) and 412x915
  (Pixel 7 preset) — the two Playwright projects
- **Partial parity:** phone is an initial pass. The `Spine` has no mobile
  equivalent and is hidden outright, and the settings sub-route create/edit
  forms deliberately keep their desktop layout. Mobile swaps the Rest screen's
  `Sidebar`/`Hud` for `MobileTopBar` + `RecentsBar` + a bottom-sheet `Switcher`.
- **Custom device:** none

## Accessibility

- **Level:** AA
- **Target size:** 24px AA minimum — asserted, not measured by any test
- **Font scaling cap:** none stated for browser text zoom. FLIP's own chrome has
  `uiScale` in `config.yaml`, 0.5x to 2x, default 1.
- **Enforced by:** **not enforced — asserted only.** Verified: there is no
  `axe` dependency anywhere in the repo and no contrast test over the nine
  palettes. What is covered is behavioural, in the e2e suite: roving tabindex
  and Space activation on the workspace picker, dialog semantics, autofocus and
  a Tab trap on the mobile switcher sheet, and Escape-to-dismiss.
- **Reduce-motion respected:** yes — `@media (prefers-reduced-motion: reduce)`
  in `apps/web/src/styles/tokens/motion.css`

## Known deliberate gaps

See CLAUDE.md's "Known, deliberate gaps" (under "Codebase conventions"). The
reasoning behind each settled position lives in `docs/decisions.md` — see
**Decision log** above.
