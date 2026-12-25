---
name: build-feature
description: Governs how a multi-step feature gets built once a plan exists (from plan-feature or plan mode), and what "done" means before handing off to the user. Use whenever the user wants to start or resume building a feature that has more than a couple of steps, or asks whether one is actually done. Covers: tracking steps as a todo list rather than ticket files, which verification commands actually gate "done" in this repo (bun run check-types/lint/test, not pnpm), and the absolute no-commit rule. Always consult this before beginning or closing out multi-step feature work, even if the user doesn't name the skill.
---

# Build feature

FLIP has no `.tickets/` directory, no phase folders, and no progress log
file — this is a solo/personal-scale project where the real tracking for
a multi-step feature is the agreed plan (from `plan-feature` or Claude
Code's own plan mode) plus a session todo list, and the real record of
what got built is the git history itself (via Conventional Commits, see
`prep-commit`). The GitHub Projects board (CLAUDE.md's "Issue tracking"
section) holds the *backlog*, not in-flight steps: a card moves to `Done`
once the work lands, but the steps along the way live in the todo list,
not on the board. This skill is the process wrapped around *that*
reality, not a port of a ticket system this repo doesn't have.

## Starting the work

1. If a plan came out of `plan-feature`, treat its step breakdown as
   the working checklist — track it with `TodoWrite` rather than
   separate ticket files. If no formal plan exists because the feature
   is small, build the checklist now from CLAUDE.md's "New feature
   checklist" (for a new API-backed resource) or from the natural build
   order for whatever's being changed.
2. Work steps in dependency order — schema before repository, repository
   before service, service before controller, backend before the
   `apps/web/src/lib/api.ts` types that depend on it, types before the
   Svelte components that bind to them. If a step's order genuinely
   isn't obvious, that's a reason to ask, not to guess past it.
3. If the plan flagged something as genuinely undesigned, stop at that
   point and resolve it with the user before building past it — don't
   let the implementation quietly invent the missing design.

## Working one step

1. Build it per CLAUDE.md's conventions for that layer — Controller /
   Service / Repository separation on the backend, controlled components
   and runes on the frontend, design tokens for anything visual. Direction
   over a prescribed solution: there's no ticket `How` section to defer
   to, so use the plan's intent and this repo's existing reference
   implementations (`services`/`workspaces`) as the pattern to match.
2. Before considering a step done, run what actually gates correctness in
   this repo — not invented commands:
   - `vp run --filter <workspace> check-types` (or `bun run check-types`
     for the whole repo) for type correctness.
   - `bun run test` (server unit tests, `bun:test`) if the step touches
     `apps/server` — new behavior needs tests with explicit `// Arrange`
     / `// Act` / `// Assert` sections per CLAUDE.md.
   - `bun run test:e2e` (or the relevant spec file directly) only if the
     step touches a critical path already covered by Playwright
     (settings CRUD, service/workspace switching, the HUD) — this repo
     deliberately keeps e2e coverage scoped, not exhaustive, so don't
     add a new spec unless the feature is genuinely critical-path.
   - `bun run lint` / `bun run check` (Biome) for anything the pre-commit
     hook would otherwise catch — useful to run proactively on a large
     change, not required per-step since the hook catches it anyway.
3. Update the `TodoWrite` list's status for the step. There's no ticket
   file `Status:` field to hand-edit, no `PROGRESS.md` to append to, and
   no per-step board state to move — the todo list is the only "in
   progress" tracking this repo needs at solo scale, and the eventual
   commit message (see `prep-commit`) is the permanent record, not a
   running log file.
4. **Never stage, commit, push, or open a PR.** CLAUDE.md's git-write ban
   is absolute and has no exception for "but this step is clearly done."
   Leave the working tree as-is; describe what changed and point at
   `git status`/`git diff` so the user can review and commit it
   themselves — or hand off to `prep-commit` if they want a drafted
   message.

## Calling the feature done

Don't declare a multi-step feature done just because each step passed in
isolation — re-check the seams, the same way the old phase-closing pass
did, just without a phase to close:

1. **Re-read the whole diff together**, read-only (`git diff`,
   `git status`) — never stage anything. Check whether an earlier step's
   assumption about a shared piece (a schema field, a wire type, a
   component prop) still holds now that a later step also exists.
2. **Re-run the full verification set** (`check-types`, `test`, `lint`,
   and `test:e2e` if a critical path was touched) across the whole diff
   together, not just trusting each step's own earlier pass.
3. **Confirm nothing from Step 3 of `plan-feature`'s "explicitly out
   of scope" list quietly crept back in** — scope creep across several
   build steps is the easiest thing to miss when checking step-by-step.
4. If you find a real gap: fix it now if it's small and within what was
   agreed; if it's genuinely new scope, say so to the user explicitly
   rather than silently expanding the diff, and offer to park it as a
   card on the board instead of growing the current change.
5. Report what shipped and what's left (if anything) in plain text to
   the user — not a written closing entry. There's no file this needs to
   land in; the commit message is where this summary ultimately belongs,
   and that's `prep-commit`'s job once the user is ready.

## What this skill is not

It doesn't tell you *how* to build any particular piece — that's
CLAUDE.md's layering/styling/testing conventions plus the agreed plan's
intent. It doesn't override CLAUDE.md — if anything here ever conflicts
with it, CLAUDE.md wins; flag the conflict instead of resolving it
silently. It never writes ticket files, phase folders, or a progress log
this repo has no precedent for — deferred work goes on the GitHub
Projects board, not into a file — and it never touches git state beyond
read-only inspection, full stop.
