---
name: plan-feature
description: Turns a new feature idea or direction into an agreed, concrete plan before any code gets written. Use whenever the user wants to add a new feature, says things like "I want to build X", "let's spec out Y", "add support for Z", or explicitly invokes "/plan-feature" — even before they've nailed down scope themselves. Drives a clarifying-questions pass (scope boundary, what's deferred, which workspace(s) it touches), checks the idea against CLAUDE.md's "Known, deliberate gaps" and "New feature checklist", and proposes an ordered, demonstrable step breakdown. Hands off to the build-feature skill for execution once the plan is agreed — this skill is upstream of that one, not a replacement for it.
---

# Plan feature

FLIP has no decision record or data-model doc, and no ticket files
anywhere in the repo — it's a solo/personal-scale project (CLAUDE.md's
own framing) where the real planning artifacts are CLAUDE.md itself
(conventions + the deliberately accepted gaps list), the code as it
stands today, and the GitHub Projects board that holds the backlog (see
CLAUDE.md's "Issue tracking" section). This skill is the process for
turning "we should build X" into a plan worth building, *before*
touching files — using those real artifacts instead of inventing ticket
infrastructure this repo doesn't have.

It's upstream of `build-feature` (which governs *executing* an agreed plan
step by step) — this skill is about getting from a loose idea to a plan
worth executing.

## Step 1 — Ground yourself in what already exists

Before asking the user anything:

- Read `CLAUDE.md` in full, if you haven't already this session — in
  particular "Known, deliberate gaps" (things already decided *not* to
  fix) and the "New feature checklist" (the reference flow for a new
  API-backed resource, modeled on `services`/`workspaces`).
- Read the actual code for the area the idea touches — there's no
  decision-record to consult instead, so the current `apps/server`
  controller/service/repository trio or `apps/web` route/component for
  the nearest existing feature *is* the ground truth. Use `Explore` or
  grep rather than assuming.
- Check the GitHub Projects board for a card that already covers the
  idea (`list_project_items`, with `field_names: ["Status"]` so you can
  see which column it's in) — an existing card usually carries the
  original framing, suggested approach, and whether it was already
  deferred on purpose.
- If the idea sounds like it overlaps a listed "known, deliberate gap"
  (e.g. concurrent-edit handling, TLS termination for proxied
  subdomains, mobile parity for a settings form), treat that gap's own
  "revisit only if it actually bites" condition as the first question:
  has it actually bitten, or is this idea addressing a hypothetical?

Come out of this step knowing which workspace(s)/package(s) the idea
touches and whether it's a new API-backed resource (→ the New feature
checklist applies directly) or something else (UI-only, infra, a change
to an existing resource).

## Step 2 — Check against what's already settled

CLAUDE.md's "Known, deliberate gaps" section is this repo's closest
equivalent to a decision record — each gap was already discussed and
deliberately left as-is. If the new idea proposes fixing one:

- Say so explicitly to the user rather than quietly working around or
  re-deciding it. Confirm the "revisit only if" condition is actually
  met now.
- If it genuinely is time to revisit, the fix belongs in the feature's
  own implementation *and* an update to that bullet in CLAUDE.md (or its
  removal) — don't leave the old gap description stale once it's fixed.

If the idea touches the YAML schema (`packages/store/src/schemas/*.ts`),
flag now that it'll need a `.default(...)`, a doc comment, and a
matching update to `defaults.ts`'s `DEFAULT_CONFIG_YAML` template per
CLAUDE.md's own instructions — this is the thing most likely to be
forgotten if it's not called out before Step 4.

## Step 3 — Grill the user

Use `AskUserQuestion` and get real answers before proposing structure.
At minimum, cover:

- **Scope boundary.** What's actually in this feature versus what sounds
  related but isn't.
- **Explicitly out of scope / deferred.** Say it back as a list and get
  it confirmed — there's no `docs/decision-record.md` §12 to park it in,
  so an explicit "not doing this now" needs to live in the plan itself
  (and, if it's worth remembering past this session, in FLIP's actual
  memory system — not a new file).
- **Surface area.** Is this a new API-backed resource (controller +
  service + repository + schema), a UI-only change, a change to an
  existing resource, or something touching `apps/bootstrap`/Docker/CI?
  This determines which checklist in CLAUDE.md applies.
- **Design-token-sensitive?** If it adds any visual surface, flag now
  that it must read `apps/web/src/styles/tokens/*.css` rather than
  introduce literals — easier to agree before code exists than to
  correct after.
- **Anything genuinely undesigned.** If part of the idea has no clear
  architecture yet, say so now and agree the boundary rather than
  letting the plan quietly imply a design that doesn't exist.

Don't move to the next step until these have real answers, not
assumptions.

## Step 4 — Propose an ordered, demonstrable step breakdown

Favor steps that are each independently demonstrable over "build the
whole backend, then the whole frontend" with nothing working until the
end — same reasoning the old vertical-slice framing used, just scaled to
a single feature instead of a 15-ticket epic. For a new resource, the
steps are usually just CLAUDE.md's "New feature checklist" in order
(schema → repository → service → controller → tests → `api.ts` types →
Svelte components → e2e if critical-path → README); for anything else,
propose the natural build order and say where the first demonstrable
checkpoint lands.

Propose this breakdown to the user and get sign-off before writing
anything — cheap to adjust as a list, expensive to adjust mid-diff.

## Step 5 — Record the plan

This repo has no ticket files to write to — the backlog lives on the
GitHub Projects board instead. Once the breakdown is agreed:

- If you're already in plan mode, the agreed breakdown *is* the plan —
  proceed via `ExitPlanMode` as normal.
- If not, and the feature is small enough to build in the current
  session, just proceed straight into `build-feature` with the agreed
  step list as your working checklist (e.g. via `TodoWrite`) — don't
  create a planning document for something that's about to be built
  immediately.
- If the user wants the plan to outlive this session (e.g. a feature
  they'll pick up days later), that's what the board is for: offer to
  write it up as a card in the matching `Backlog - *` column, with the
  agreed step breakdown in the card body. Don't write a planning file
  into the repo, and never invent a new repo convention (a
  `.tickets/`-style directory) unilaterally.

Tell the user the plan is agreed and ready — don't start building without
saying so. That's what `build-feature` is for.

## What this skill is not

It doesn't execute anything — that's `build-feature`. It doesn't override
CLAUDE.md's conventions or the "Known, deliberate gaps" list; it's
specifically the process for noticing when one of those gaps is worth
revisiting, not a way around them. It never invents ticket/phase
infrastructure (`.tickets/`, a decision-record file, a data-model file)
that this repo has deliberately never had — the GitHub Projects board is
the one and only backlog.
