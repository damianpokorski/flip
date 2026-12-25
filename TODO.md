# TODO

Working backlog generated from a full-codebase gap review (2026-11-29). Each
entry is a candidate improvement, not a commitment — triage freely. Entries
that overlap a bullet in CLAUDE.md's "Known, deliberate gaps" are excluded;
those are already deliberate and revisit-only-if-it-bites by design.

Status values: `open` (not started), `in-progress`, `done`.

## Priority picks

These five are flagged as the highest-leverage fixes from the review —
everything else below is the full list they were drawn from.

- [ ] **Shift+Left/Right workspace-switch shortcut is documented but not implemented** (see Frontend #1)
- [ ] **No UI to delete/rename a workspace** (see Frontend #2)
- [x] **Dead `HEALTH_CHECK_*_MS` env vars** (see Backend #1) — done
- [ ] **Failed service delete fails silently** (see Frontend #7)
- [ ] **Docker image is amd64-only** (see Infra #2)

---

## Backend / API (`apps/server`, `packages/store`, `packages/env`)

### 1. Dead health-check env vars
- Status: done
- Area: `packages/env/src/server.ts`, `apps/server/src/services/HealthCheckService.ts:33`
- Description: `HEALTH_CHECK_INTERVAL_MS` and `HEALTH_CHECK_TIMEOUT_MS` are validated/documented env vars that are never read anywhere. Actual tick cadence is a hardcoded `TICK_MS = 5_000`; actual timeout comes from YAML (`healthCheckTimeoutMs`), not the env var. Setting these env vars silently does nothing.
- Resolution: removed `HEALTH_CHECK_TIMEOUT_MS` (redundant with YAML's `healthCheckTimeoutMs`, which is the real per-install timeout); wired `TICK_MS` to the now-meaningful `HEALTH_CHECK_INTERVAL_MS` (default unchanged at 5000ms). Documented in `.articles/04-reference/02-environment-variables.md`.

### 2. `CORS_ORIGIN` only accepts one origin
- Status: done
- Area: `packages/env/src/server.ts`, `apps/server/src/index.ts`
- Description: `z.url()` single-value schema — no way to allow multiple LAN hostnames without disabling CORS checks altogether.
- Resolution: `CORS_ORIGIN` now accepts a comma-separated list, validated per-origin and passed through to `@elysiajs/cors`'s `origin` option as a string array. Doc updated.

### 3. No cross-field port collision validation
- Status: done
- Area: `packages/env/src/server.ts`
- Description: `PORT`, `CADDY_ADMIN_PORT`, and the fixed proxy ports (80/8080) aren't checked against each other; a collision fails confusingly at runtime instead of at startup validation.
- Resolution: per-field zod schemas can't cross-reference each other in `@t3-oss/env-core`, so added a plain runtime check after `createEnv()` that throws a clear error if `PORT`, `CADDY_ADMIN_PORT`, or Caddy's own fixed proxy port (80 prod / 8080 dev) collide. Skipped under `SKIP_ENV_VALIDATION`, matching the rest of validation.

### 4. `PATCH /config` only writes `theme`
- Status: done
- Area: `apps/server/src/controllers/config.ts`, `apps/server/src/services/ConfigService.ts`
- Description: every other scalar setting (`healthCheckTimeoutMs`, `maxParallelFrameLoads`, `uiScale`) is YAML-only/read-only-via-API, while `theme` is API-writable — an inconsistency, not a deliberate design split per CLAUDE.md's Config-tab note (which only covers the *structured resources* being read-only, not scalar settings).
- Resolution: `PATCH /config`'s body is now a partial object (new `ConfigPatchModel`) covering `theme`/`healthCheckTimeoutMs`/`maxParallelFrameLoads`/`uiScale`, with TypeBox bounds mirroring `packages/store`'s zod schema so an out-of-range value is rejected as a 422 at the HTTP boundary rather than reaching `@flip/store`'s own validation. `proxySecret` deliberately stays excluded — it only ever rotates via `/proxy-secret/regenerate`. `ConfigService.update`'s type widened to match. No frontend UI was added for these fields (kept this chunk backend-only, per the agreed Backend/API scope) — still YAML-only from a UI perspective until/unless a settings form is built. Added test coverage in `ConfigService.test.ts` and `config.test.ts`, plus an end-to-end smoke test against a real temp `config.yaml` confirming round-trip persistence and 422 rejection.

### 5. No config export/import or backup-restore path
- Status: done
- Area: `README.md`
- Description: `GET /config/raw` is read-only by design; there's no way to download/restore the whole `config.yaml` short of filesystem-level volume copy.
- Resolution: went with the README-callout option rather than new API surface, per the original suggestion — added a "Backing up and restoring" section explaining `config.yaml` is the entire state, safe to copy any time (atomic writes), with `docker cp` backup/restore commands.

### 6. No pagination/bulk ops on services or workspaces
- Status: done (bulk delete only — pagination intentionally dropped)
- Area: `apps/server/src/controllers/services.ts`, `workspaces.ts`, their services, and their tests
- Description: `GET /services`/`GET /workspaces` return everything; no bulk create/delete. Fine at current scale.
- Resolution: added `DELETE /services` and `DELETE /workspaces`, each taking `{ ids: string[] }` and all-or-nothing (every id must exist before any deletion happens, same up-front-check pattern as `reorder()`; ids are de-duplicated). Workspace bulk delete additionally refuses a batch that would empty every workspace, generalizing the existing single-delete guard, and reuses `delete()`'s cascade-reassignment per id — verified via an end-to-end smoke test that cascading through a multi-workspace batch correctly reassigns member services to whichever workspace survives. Pagination was dropped: the whole config is one YAML file fully loaded into memory on every request, so it wouldn't save any real I/O at this scale — bulk create was also not built, since no concrete need for it surfaced. Added test coverage in both services' and both controllers' test files.

### 7. `SitesService` doesn't fall back to nested `index.html`
- Status: done
- Area: `apps/server/src/services/SitesService.ts` (`getFile`)
- Description: only defaulted to `index.html` at the site root; a request like `/api/sites/slug/about/` didn't fall back to `about/index.html`, breaking multi-page static sites or SPAs with nested client-side routes. Traversal protection itself was already solid.
- Resolution: `SitesService.getFile` now tries the direct subpath first, then falls back to `<subpath>/index.html` before throwing `NotFoundError` — same containment check as before (unchanged `resolveSiteFile`), just tried at two subpaths instead of one. Added test coverage with real temp-dir fixtures in `SitesService.test.ts`.

### 8. No MIME override for unusual static-site extensions
- Status: done (verified not a real gap — no code change)
- Area: `packages/store/src/sites.ts`
- Description: relies entirely on `Bun.file()`'s content-type inference; `.wasm`/`.map`/etc. aren't special-cased.
- Resolution: empirically tested Bun's MIME inference against `.wasm`, `.map`, and ~25 other common static-site extensions (fonts, images, video, `.webmanifest`, `.json5`, `.gltf`/`.glb`, etc.) — all resolved to correct content types already. Only a genuinely obscure extension (`.wgsl`) fell back to `application/octet-stream`, which is a reasonable default. Building an override table would be speculative complexity for a problem that doesn't exist; left as-is per CLAUDE.md's "don't add handling for scenarios that can't happen."

### 9. No structured request logging
- Status: done
- Area: `apps/server/src/router.ts`
- Description: no access logging anywhere (Elysia `onRequest` or Caddy `log` directive) — only ad hoc `console.log`/`console.error` inside individual services, making after-the-fact debugging of LAN client behavior hard.
- Resolution: added `onRequest`/`onAfterResponse` hooks on the shared `/api` router logging `[http] METHOD path status durationMs` for every request. Caddy's own access log wasn't touched — the Elysia-level log already covers the API surface that actually needed it.

### 10. `/api/health` has no version/build field
- Status: done
- Area: `apps/server/src/controllers/health.ts`, `apps/server/src/telemetry.ts`
- Description: can't correlate a bug report with a specific `ghcr.io/.../flip:<version>` image tag from the health payload alone.
- Resolution: added a `version` field to `TelemetrySnapshot`/`HealthReport`, sourced from a new `FLIP_VERSION` env var baked into the image at build time (`Dockerfile`'s `ARG FLIP_VERSION=dev` + `.github/workflows/ci.yml`'s docker job passing the semantic-release version as a build arg); falls back to `"dev"` outside the built image. Added test coverage in `health.test.ts`.

### 11. No `unhandledRejection`/`uncaughtException` handlers
- Status: done
- Area: `apps/server/src/index.ts`
- Description: `SIGTERM`/`SIGINT` are handled for graceful shutdown, but a stray unhandled rejection elsewhere crashes the process without going through that path.
- Resolution: added `uncaughtException`/`unhandledRejection` handlers that funnel into the same `shutdown()` path (stop telemetry, stop health checks, stop caddy), exiting with code 1 instead of the signal handlers' 0 since it's an actual failure.

### 12. `shutdown()` has no timeout around Caddy exit
- Status: done
- Area: `apps/server/src/index.ts`, `CaddyProxyService.stop()`
- Description: awaits `this.process.exited` with no timeout; a wedged Caddy process could hang shutdown past Docker's stop grace period.
- Resolution: `CaddyProxyService.stop()` now races the exit await against a 5s timeout (overridable per-call, used by its new test to avoid a real wait), escalating to `SIGKILL` if caddy hasn't exited in time. Added `apps/server/src/services/CaddyProxyService.test.ts` coverage for the escalation path.

### 13. Container runs as root; `DATA_DIR` created `0o777`
- Status: done (documented, not changed — see also Infra #5, same underlying item)
- Area: `Dockerfile`
- Description: reasonable homelab tradeoff (Caddy needs port 80) but undocumented — a security-conscious self-hoster will ask about it.
- Resolution: added a comment at the top of the Dockerfile's runtime stage explaining why there's no `USER` directive (Caddy needs port 80; `/data` is created `a+rwx` regardless of host-side mount ownership — see `fs-yaml.ts`'s `CREATED_MODE`), and when it'd be worth revisiting. Behavior intentionally unchanged.

### 14. `InternalServerError` is defined but never thrown
- Status: done
- Area: `apps/server/src/errors.ts`
- Description: registered error class, only ever instantiated in its own unit test; the real 500 path in `errorPlugin.onError` returns a plain object instead. Inconsistent with the documented "extend HttpError and throw it" pattern.
- Resolution: `onError`'s fallback branch now constructs an `InternalServerError()` and derives `set.status`/the response message from it instead of inlined `500`/`"Internal Server Error"` literals. Existing test coverage (`errors.test.ts`) already exercised this path and still passes unchanged.

### 15. No uniqueness check on workspace `label`
- Status: done
- Area: `apps/server/src/services/WorkspacesService.ts`, `apps/server/src/controllers/workspaces.ts`
- Description: two workspaces can end up with identical 2-character spine labels, which is visually ambiguous in the UI.
- Resolution: added `assertLabelAvailable()` in the service layer, called from both `create` and `update` (excluding the workspace's own id on update, so it can keep its existing label). Throws `BadRequestError` on collision. Controller's `POST /`/`PUT /:id` response models updated to include `400: "BadRequestError"`, matching the `services` controller's existing pattern. Added test coverage in `WorkspacesService.test.ts`.

---

## Frontend (`apps/web`)

### 1. Shift+Left/Right workspace-switch shortcut is documented but not implemented
- Status: done
- Area: `apps/web/src/routes/+layout.svelte` (`onKeydown`), `apps/web/src/lib/app-state.svelte.ts` (`cycleWorkspace`), `apps/web/src/components/shell/Spine.svelte`, `apps/web/e2e/service-switcher.spec.ts`
- Description: both the docs site and the in-app shortcuts list advertise "Previous/next workspace: Shift+Left, Shift+Right," but no handler exists for it. Users who try it will think the app is broken.
- Resolution: added a `cycleWorkspace(delta)` method to `AppState` (wraps around `this.workspaces`' own order) and wired it into `+layout.svelte`'s global keydown handler, guarded by `isTypingTarget()`, placed before the HUD-only arrow-key branch so it works regardless of HUD state. Also added a `data-active` attribute on `Spine.svelte`'s workspace-pill wrapper, independent of the existing visual `active` class (which is deliberately gated to the shell route) — needed as a test hook to observe `activeWs` changes while on a non-shell route. Added two e2e tests to `service-switcher.spec.ts` (cycle forward/back; suppressed while typing in a form field) — full functional + visual e2e suites re-run clean, no regressions.

### 2. No UI to delete or rename a workspace
- Status: done
- Area: `apps/web/src/routes/settings/workspaces/+page.svelte`, `apps/web/e2e/settings-workspaces.spec.ts`
- Description: the backend (`WorkspacesService.delete`, with full cascade-reassignment logic) is fully built but has zero frontend entry point — currently unreachable from the UI.
- Resolution: added a "⋮" menu (mirroring the services page's row-menu pattern) to each column head with Rename and Delete — Rename swaps the head into an inline name/label edit form (Enter/Escape shortcuts); Delete is hidden entirely when it's the only remaining workspace (mirroring the backend's own last-workspace guard) and otherwise confirms with a message naming the cascade target and how many services will move there. Added an e2e spec covering create → rename → delete, asserting the seeded service actually cascades to another workspace rather than being deleted. This also closes the "no workspace create/rename/delete spec" part of item #13 below.

### 3. Interactive elements only handle Enter, not Space
- Status: done (expanded scope — see below)
- Area: originally cited `ServiceRow.svelte`, `ServiceTile.svelte`, `Toggle.svelte`, `Spine.svelte`, `ServiceForm.svelte` — turned out to be the same bug in 19 places across the whole component tree
- Description: custom `role="button"/"radio"/"switch"` divs with `onkeydown` handling only `Enter` — breaks standard ARIA keyboard-activation expectations (Space should also activate buttons/switches).
- Resolution: added a shared `isActivationKey()` helper (`apps/web/src/lib/keyboard.ts`) and fixed every occurrence of this pattern repo-wide, not just the originally-cited files — it turned out to be identical in 19 places (`TabBar`, `WorkspacePill`, `WorkspaceChip`, `RecentsBar`, `ServiceCard`, `SettingsRow`, `InjectionList`, `Switcher`'s scrim, both settings list pages' row/menu-toggle handlers, the workspaces board's menu-toggle and add-column, plus the 5 originally cited). Each now also calls `preventDefault()` so Space doesn't scroll the page. Verified against the full functional, visual, and mobile e2e suites (no regressions) in a real browser.

### 4. `ServiceForm`'s radiogroups aren't real radiogroups
- Status: done
- Area: `ServiceForm.svelte` (workspace picker, site picker, hue swatches)
- Description: every option gets its own `tabindex="0"` rather than roving tabindex, so tabbing through many services/sites is slow and non-standard for a `role="radiogroup"`.
- Resolution: implemented roving tabindex for all three groups (one `tabindex="0"` on the checked option, or the first when nothing's checked yet, `-1` on the rest); arrow keys move both focus and selection together. Along the way, also fixed the hue-swatch picker's ARIA role — it was `role="button"` per-swatch with no group semantics despite being a single-select set exactly like the other two; it's now a proper `role="radiogroup"`/`role="radio"` with `aria-checked`. Refs use a Svelte action (`registerSiteRef`/`registerWorkspaceRef`/`registerHueRef`) rather than `bind:this` into a dynamic object, matching the existing pattern in `Frame.svelte`'s `registerFrame` (avoids a `binding_property_non_reactive` warning). Added an e2e test covering Space activation and arrow-key roving tabindex on the workspace picker.

### 5. HUD search has no live-region announcement
- Status: done
- Area: `Hud.svelte`
- Description: the `{count} of {total}` suffix updates visually on every keystroke but isn't announced to screen readers (input is deliberately readonly/unfocusable by design).
- Resolution: the count span now has `aria-live="polite"`/`aria-atomic="true"` and is always rendered (text toggles instead of the whole node mounting/unmounting), since a screen reader only reliably announces a content *change* inside an already-present live region.

### 6. Mobile `Switcher` sheet has no dialog semantics
- Status: done
- Area: `Switcher.svelte`, `apps/web/e2e/mobile/mobile-shell.spec.ts`
- Description: no `role="dialog"`/`aria-modal`, no focus trap, and Escape doesn't close it (the global layout's Escape only toggles `appState.hudOpen`, not the page-local `switcherOpen` state).
- Resolution: added `role="dialog"`/`aria-modal="true"`/`aria-label` to the sheet, a Tab/Shift+Tab focus trap scoped to its own focusable elements, and an explicit `focus()` on mount (the native `autofocus` attribute turned out unreliable for a dynamically-inserted element after prior interaction — verified via a failing e2e test before switching to it). Escape handling lives entirely inside `Switcher.svelte` itself (a `<svelte:window>` listener that mounts/unmounts with the component) rather than touching the unrelated desktop-only Hud handler in `+layout.svelte`. The scrim backdrop is now excluded from the tab order (`tabindex="-1"`), matching how a native dialog's backdrop isn't a keyboard stop — Escape is the keyboard dismissal path instead. Added e2e coverage for Escape-dismiss and the dialog/focus-trap behavior.

### 7. Failed service delete fails silently
- Status: open
- Area: `apps/web/src/routes/settings/services/+page.svelte:41-50` (`remove()`)
- Description: on delete failure, only `console.error` — a failed delete looks identical to a successful one to the user. Worst concrete instance of the broader ad hoc `{ data, error }` pattern CLAUDE.md already flags as a known gap, since it's a destructive action with a silent no-op failure mode.
- Suggested approach: minimal inline error banner on failure — doesn't require building the full toast system CLAUDE.md defers.

### 8. Config settings page gets stuck on "loading…" on fetch failure
- Status: open
- Area: `apps/web/src/routes/settings/config/+page.svelte:13-17,87`
- Description: if `api.config.raw.get()` errors, `file` stays `null` forever with no error state shown.
- Suggested approach: add an error branch alongside the loading/loaded branches.

### 9. No bulk/multi-select actions for services
- Status: open
- Area: services settings page + drag-reorder board
- Description: every operation (delete, workspace reassignment) is one row at a time.
- Suggested approach: defer unless service counts in practice make this painful — lower priority than the above.

### 10. No undo for destructive actions
- Status: open
- Area: services settings page (native `confirm()` on delete)
- Description: no toast-with-undo pattern; a `confirm()` dialog is the only safety net.
- Suggested approach: low priority; revisit only alongside a broader toast/notification system if one gets built.

### 11. No PWA manifest/service worker
- Status: open
- Area: `apps/web/src/app.html`
- Description: favicon/apple-touch-icon exist but no web manifest — can't "Add to Home Screen" despite a real mobile layout pass already existing.
- Suggested approach: add a minimal `manifest.json` (name, icons, theme color from existing tokens, `display: standalone`) — no service worker/offline support needed to get the install prompt.

### 12. No i18n
- Status: open
- Area: all of `apps/web/src/routes`/`components`
- Description: all UI strings are hardcoded English literals.
- Suggested approach: out of scope unless there's actual demand — flagging for visibility only.

### 13. e2e coverage holes
- Status: open (partially resolved — see below; remainder planned for its own chunk)
- Area: `apps/web/e2e/*.spec.ts`
- Description: no spec exercises `ServiceForm`'s probe button, hue-swatch picker, injection rows, or source (external/local) toggle; no workspace create/rename/delete spec (blocked on #2 above); no appearance/theme-switch spec; `settings-workspaces.spec.ts` covers card drag only, not column (workspace) reorder (`handleColumnFinalize`, `+page.svelte:117-127`).
- Resolution so far: the workspace create/rename/delete gap is closed (added alongside #2's UI work). Still open: `ServiceForm` probe/hue/injection/source-toggle coverage, appearance/theme-switch spec, workspace column-reorder spec — planned as their own chunk.
- Suggested approach: add specs incrementally alongside whichever feature above gets built first (e.g. workspace delete/rename ships with its own e2e spec).

---

## Infra / CI / Release

### 1. No image vulnerability scanning or SAST
- Status: open
- Area: `.github/workflows/ci.yml`
- Description: only Dependabot's known-CVE alerts exist; no Trivy/Grype container scan, no CodeQL.
- Suggested approach: add a Trivy scan step against the built image in `ci.yml`; CodeQL via a standard `github/codeql-action` workflow.

### 2. Docker image is amd64-only
- Status: open
- Area: `.github/workflows/ci.yml:218-224` (`docker/build-push-action`)
- Description: no `platforms: linux/amd64,linux/arm64` — cuts out Raspberry Pi/arm64 homelab users, a plausible chunk of this app's actual audience.
- Suggested approach: add `platforms` input + QEMU/buildx setup step; verify Bun/Caddy base images both publish arm64 variants (they do).

### 3. No SBOM/provenance attestation on published image
- Status: open
- Area: `.github/workflows/ci.yml:218-224`
- Description: `build-push-action` doesn't pass `sbom: true`/`provenance: true`.
- Suggested approach: add both flags — low effort, standard practice for a publicly published image.

### 4. Dependabot doesn't track Docker base images
- Status: open
- Area: `.github/dependabot.yml`
- Description: has `github-actions` and `bun` ecosystems but no `docker` entry, so `oven/bun:1.3.14` and `caddy:2` pins in the Dockerfile are never auto-bumped.
- Suggested approach: add a `package-ecosystem: "docker"` entry pointed at the Dockerfile's directory.

### 5. No `USER` directive in Dockerfile
- Status: done (documented, not changed — duplicate of Backend #13, resolved there)
- Area: `Dockerfile`
- Description: duplicate of Backend #13 above — runtime container runs as root throughout.
- Resolution: see Backend #13 — a comment now explains the tradeoff in the Dockerfile itself; behavior intentionally unchanged.

### 6. No `SECURITY.md`
- Status: open
- Area: repo root
- Description: no vulnerability disclosure policy, despite CLAUDE.md itself documenting several real security trade-offs (no auth, forgeable headers, plaintext inject values).
- Suggested approach: a short informal policy pointing reporters to GitHub Security Advisories or an email.

### 7. No issue/PR templates or `CODE_OF_CONDUCT.md`
- Status: open
- Area: `.github/`
- Description: confirmed absent; README says "issues and PRs are welcome" with no structure around that invitation.
- Suggested approach: minimal `ISSUE_TEMPLATE/bug_report.md` + `PULL_REQUEST_TEMPLATE.md`; CODE_OF_CONDUCT is lower priority for a solo-maintained project.

### 8. No commit-signing setup guidance for contributors
- Status: open
- Area: `CONTRIBUTING.md`
- Description: `main`'s branch ruleset requires signed commits, but CONTRIBUTING never explains how to set up GPG/SSH commit signing — a first-time contributor's PR will fail the ruleset with no in-repo guidance.
- Suggested approach: add a short "Commit signing" section linking to GitHub's own signing-setup docs.

### 9. No backup/restore guidance in README
- Status: open
- Area: `README.md`
- Description: the "Keeping it running" section covers health/restart/autoheal but not backup, despite the data model being trivially backupable (one YAML file in `DATA_DIR`).
- Suggested approach: one short paragraph — "back up `DATA_DIR/config.yaml` directly; restore by stopping the container, replacing the file, and restarting."

### 10. No in-app update-check/notification
- Status: open
- Area: n/a (doesn't exist in `apps/server` or `apps/web`)
- Description: users must manually watch GitHub Releases for new versions.
- Suggested approach: low priority nice-to-have; a periodic check against the GitHub Releases API surfaced in the settings UI, if ever pursued.

### 11. Test-coverage asymmetries
- Status: open
- Area: `packages/store/src/combined-file.ts`, `packages/store/src/schemas/config.ts`, `packages/store/src/schemas/workspace.ts`, `apps/server/src/telemetry.ts`
- Description: these lack `.test.ts` siblings despite containing real logic (the shared `YamlFile` wrapper all resource facades sit on; the health-check diagnostics snapshot backing `/api/health`), while comparable files elsewhere (`schemas/service.ts`) are tested.
- Suggested approach: add tests per CLAUDE.md's existing repository/service testing conventions — temp-dir fixture tests for `combined-file.ts`, schema-parsing tests for the two zod schema files, mocked-dependency tests for `telemetry.ts`.

### 12. `apps/web` has no unit tests (undocumented as deliberate)
- Status: open
- Area: `apps/web`, CLAUDE.md's "Unit testing" section
- Description: coverage is 100% delegated to Playwright e2e; reasonable for a controlled-component Svelte app, but CLAUDE.md's testing section is silent on whether this is intentional.
- Suggested approach: either add a short note to CLAUDE.md confirming this is deliberate, or add minimal unit tests for pure logic (e.g. `app-state.svelte.ts` derivations) if that silence wasn't actually a decision.
