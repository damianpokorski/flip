# Decisions

Settled architectural, dependency and tooling choices for this repo. Cite their
IDs (e.g. D-3) in commits and card bodies. Decisions here are settled — if one
blocks you or looks wrong, stop and ask rather than working around it.

Amending: keep the ID, rewrite the text, and add a line to **Amendments** at the
bottom saying what changed and when.

Created 2026-12-27, when this repo adopted the shared SDLC practices. Before
that, settled positions lived inline in CLAUDE.md's topical sections with no IDs
to cite — which is why every deviation this repo declared read as "no entry
yet". These entries are those positions, written down properly for the first
time.

---

### D-1 — Claude Code never writes to git here
**2026-12-27 · settled**

`git commit`, `git push`, and every state-changing `gh` command are off limits,
with no exception for "but this is clearly done". Enforced at the permission
level in `.claude/settings.json`'s `deny` list as well as stated in CLAUDE.md.

**Why:** the owner is the only committer, so their review sits on every change
rather than on a subset they happened to look at. The shared SDLC default
permits per-item commit authority; this repo declines it.

**What lost:** `ask-per-item` authority, which would trade that guarantee for
speed. Reconsidered 2026-12-27 and kept as-is.

### D-2 — Biome formatter options are set explicitly
**2026-12-27 · settled**

Every formatter option this repo relies on is written in `biome.json`, not left
to Biome's defaults: `indentStyle`, `indentWidth`, `lineWidth`, `quoteStyle`,
`semicolons`, `trailingCommas`.

**Why:** an unset option is a silent dependency on a tool default. When that
default changes in a Biome release, the next person to run the formatter
reformats the whole repo in one commit, and whatever real change rode along with
it is unreviewable.

**Note:** the values are this repo's current behaviour made explicit, not a
match to any other repo's taste. `lineWidth: 80` and `semicolons: "always"` are
Biome's defaults, written down. Only `indentStyle` actually changed — see D-3.

### D-3 — Indentation is spaces, width 2
**2026-12-27 · settled**

**Why:** it matches the other repos on these practices, and indentation style is
arbitrary enough that consistency across repos is the only argument available.
This repo used tabs until 2026-12-27, when 156 files were reformatted — verified
whitespace-only by `git diff --ignore-all-space`, which reduced them to nothing. 150
landed as the reformat commit: 149 whose diff is whitespace-only, plus `biome.json`,
which carries the option change that caused the reformat. The remaining six — two
`package.json`s and four test files — also gained real changes and rode in the commits
that made those, so their diffs are not whitespace-only on their own.

**What lost:** tabs, which had no stated reason beyond being what the repo
started with.

### D-4 — There is no `In progress` column
**2026-12-27 · settled**

The board's `Status` options are `Backlog`, `Backlog - Features`,
`Backlog - Improvements`, `Done`.

**Why:** at solo scale, in-flight work is a session todo list, not a board
state. A card that sits in `In progress` across sessions records nothing a todo
list doesn't, and going stale there is worse than not having the column.

### D-5 — The release job lives in `ci.yml`
**2026-12-27 · settled**

semantic-release runs as a job inside `.github/workflows/ci.yml`, gated on the
check job passing on `main`. There is no `release.yml`.

**Why:** one file makes the `ci → release → docker` dependency graph visible in
one read. The shared SDLC default suggests a separate release workflow; that
would split a graph that is easier to follow whole.

**Note:** three documents named a `release.yml` that never existed until this
was corrected on 2026-12-27 — CLAUDE.md, `mise.toml` and
`.github/dependabot.yml`. A fourth named a non-existent `docs.yml`.

### D-6 — Coverage is gated at 90% lines, in every workspace that has tests
**2026-12-27 · settled**

`apps/server/bunfig.toml` and `packages/store/bunfig.toml` each set
`coverageThreshold = { lines = 0.90, functions = 0.0 }`, each exclude the other
workspace's files via `coveragePathIgnorePatterns`, and each run `--coverage` in their
own `test` script, so `bun run test` enforces the gate rather than merely reporting it.

**Why:** reporting-only coverage slides. The gate was set by writing the missing tests
up to it, not by setting it where the suite already happened to sit. 23 tests were added
to reach it: `telemetry.ts` had no test file at all (77.78% functions, 88.46% lines ->
100% / 98.72%), `HealthCheckService`'s `running` getter and interval-tick failure path
were untested (78.57% -> 93.33% functions, 91.95% -> 100% lines), `ProbeService` never
exercised a body-cancel rejection or a title-less page (60% -> 80% functions), the
`POST /config/proxy-secret/regenerate` route had no test, and the line-break guard on an
injection *key* — the one thing stopping a `localStorage` key from smuggling a Caddyfile
directive — was covered only for `value`. Lowest per-file line coverage is now 96.63%
(`packages/store`) and 97.22% (`apps/server`).

**Three bun:test mechanics this depends on**, all verified against the pinned bun 1.3.14
and recorded so nobody "simplifies" them away:

- The threshold is checked **per file**, not against the workspace aggregate.
- **Specifying one key defaults the others to the same value**, so `lines = 0.90` alone
  silently also demands 90% *functions*. `functions` must be written explicitly.
- For a class with **no explicit `constructor`**, bun counts a synthetic constructor it
  never marks covered, capping per-file function coverage however complete the tests
  are. Measured on a two-class fixture: identical classes report 66.67% without an
  explicit constructor and 100% with one. That is why `SitesRepository` (2 methods) sits
  at 66.67% and `ConfigRepository` (3 methods) and `AsyncLock` at 75% with every method
  under test.

**Why `functions = 0.0`:** it is forced by that third mechanic, not chosen. The only
workaround is an empty `constructor() {}`, which Biome's recommended
`noUselessConstructor` rejects — so the repo cannot both gate functions and pass lint.
Functions stay reported; lines are the honest signal and carry the gate. **If a future
bun release stops counting the synthetic constructor, gate functions too** rather than
leaving this as-is.

### D-7 — Accessibility AA is asserted, not enforced
**2026-12-27 · settled, with a revisit condition**

WCAG 2.2 AA is the stated bar. Keyboard and ARIA behaviour is covered by e2e
specs; **colour contrast is not** — there is no `axe` anywhere in the repo and no
contrast test over the nine `data-theme` palettes.

**Why accepted for now:** the palettes were adopted wholesale from an existing
design project rather than authored here, and only the default has visual
baselines.

**Revisit when:** a palette is edited by hand, or a tenth is added. Either means
the contrast ratios are no longer inherited and need checking. Adding `axe` to
the existing Playwright run is the cheaper half and can happen sooner.

### D-8 — This repo is Shape B, a server + web monorepo

- **Status:** decided
- **Why:** there are two deployables that genuinely fight over dependencies — a
  SvelteKit static SPA and a Bun-native Elysia API — plus a data layer both
  runtimes import (`packages/store`) and a docs site that must stay out of the
  image. A flat layout forces all of that through one `package.json`.
- **What lost:** Shape A, a single app. It was never a real fork once the store
  had to be imported by both the server and the browser bundle, which is what
  the leaf-file subpath exports (`@flip/store/health-bucket`) exist to serve.
- **Revisit when:** never, realistically. The shape is the most expensive
  decision to reverse and nothing about it is straining.

### D-9 — The visual direction is adopted from a separate design project

- **Status:** decided
- **Why:** a complete, already-proven token set existed — nine palettes, the
  Oswald/Fira Code split, the blue-means-state and mauve-means-drag rules — and
  re-deriving that against real content would have cost more than adopting it.
- **What lost:** hand-rolled tokens, which would have been the default for a
  project this size with no system to inherit. Adopting also carried the cost
  recorded in D-7: the palettes' contrast ratios are inherited rather than
  verified here.
- **Revisit when:** a palette is hand-edited or a tenth added — the same trigger
  as D-7, because that is the point the direction stops being inherited.

### D-10 — Components are the project's own; only tokens come from the system

- **Status:** decided
- **Why:** the token scales are deliberately not a 4px grid (5px, 7px, 9px are
  load-bearing at this density), and a utility framework's default scales fight
  that directly. One of the two had to give. Tailwind was removed outright and
  every component is a hand-rolled scoped `<style>` block against the tokens.
- **What lost:** tokens-and-components, which would have bought time and cost
  the density. Also a component library and an icon library, both declined —
  icons are single Fira Code glyphs and a service mark is two letters.
- **Revisit when:** only if the hand-rolled set becomes the bottleneck, which at
  this surface area it is not.

### D-11 — Stored data changes shape by defaults plus one-time transforms

- **Status:** decided
- **Why:** "defaults only" is free until the first rename, at which point no
  mechanism exists and one gets invented under pressure. Allowing transforms up
  front costs nothing and removes that moment. The repo already has one:
  `migrateLegacyConfigIfNeeded()` folds a pre-single-file install's separate
  `services.yaml`/`workspaces.yaml` into the nested `config.yaml`, preserving
  per-entry comments by moving YAML nodes, and is a no-op thereafter.
- **What lost:** versioned migrations, which would handle removals and renames
  properly at the cost of real ceremony on a single hand-edited file; and
  defaults-only, which cannot express a rename at all.
- **Revisit when:** a field is genuinely removed, renamed, or changes meaning.
  Note the standing limit: boot-time backfill reconciles **top-level** fields
  only, so a newly-defaulted *nested* field on a Service or Workspace is
  in-memory until the next write touches that entry. If presence on disk
  matters, it is a transform, not a default.

### D-12 — There is no `docs/data-model.md`

- **Status:** gap
- **Why:** the shape is carried by the zod schemas in
  `packages/store/src/schemas/`, documented for users in
  `.articles/04-reference/01-config-yaml.md`, and documented for hand-editors in
  `defaults.ts`'s `# Fields:` block, which `ensureExists()` self-tests at boot. A
  fourth copy is a fourth thing to keep in sync.
- **What lost:** a single place showing the implicit relations — workspace
  membership and display order are both positional, with no `ws` key and no
  `position` field on disk — and one write-path trace through controller to
  service to repository to `YamlFile`. Reviewed 2026-12-30 and declined: those
  two facts live in CLAUDE.md's gaps section instead.
- **Revisit when:** a second persisted file appears, or an entity gains a real
  foreign key rather than a positional one.
