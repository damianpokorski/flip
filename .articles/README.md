# .articles

Source markdown for FLIP's usage documentation site (Astro Starlight, built in a separate task and published to GitHub Pages). Nothing in here is shipped in the Docker image.

## Layout

Numbered section folders, numbered files. The numeric prefix is only for sorting on disk; the published order comes from `sidebar.order` in each file's frontmatter.

- `01-getting-started/` - install, first service, upgrading
- `02-guides/` - task-oriented recipes and use cases
- `03-concepts/` - how and why FLIP behaves the way it does
- `04-reference/` - config fields, env vars, shortcuts, troubleshooting

## Frontmatter

```yaml
---
title: "Page title"
description: "One sentence, used for search and link previews."
sidebar:
  order: 1
---
```

## Voice

- Written for a homelab newcomer: comfortable with Docker, not necessarily with reverse proxies, wildcard DNS or YAML. Explain the why, not just the command.
- Friendly and practical: second person, short paragraphs, no fluff.
- No emoji. Names in prose, numbers and machine strings (`config.yaml`, `PROXY_DOMAIN`, `200`) in code formatting.
- FLIP only: do not compare against other dashboards.
- Keep pages short and to the point. Search for `TODO:` to find anything still unwritten.
- Internal links are absolute and include the site base (`/flip/...`); update them if `base` in `apps/docs/astro.config.mjs` changes.
- Verify facts against source (`packages/store/src/defaults.ts`, `packages/env`) rather than copying from the README.

## Screenshots

Screenshots come from `bun run docs:screenshots`, which runs `apps/web/e2e/showcase/screenshots.spec.ts` against a disposable data file. Review the changed PNGs by hand before committing, and rerun after a UI change.

Every screenshot has a light/dark pair, shown automatically depending on the reader's docs-site theme — the default (unsuffixed) filename is the app's `catppuccin-mocha` theme, and the `-day` suffix is `rose-pine-dawn` (the pairing `apps/docs/src/styles/flip.css` already maps the docs site's own light palette to). The spec captures both passes by looping over a `theme`/`suffix` pair and `PATCH`-ing `/api/config` before each one.

Since the content loader only reads `.md`, there is no MDX/component import for this — use raw HTML with Starlight's built-in `dark:sl-hidden` / `light:sl-hidden` utility classes instead of a plain `![]()`:

```html
<img
  src="/flip/screenshots/dashboard.png"
  alt="The FLIP dashboard."
  class="light:sl-hidden"
/>
<img
  src="/flip/screenshots/dashboard-day.png"
  alt="The FLIP dashboard."
  class="dark:sl-hidden"
/>
```

A raw `<img>` bypasses Astro's asset-optimization pipeline entirely, so unlike a plain Markdown image these pairs live in `apps/docs/public/screenshots/` (served verbatim, path prefixed with the site's base), not `src/assets/screenshots/` — written there directly by `screenshots.spec.ts`.

Starlight's own `.sl-markdown-content :is(img, ...) { display: block }` reset (in `@layer starlight.content`, declared *after* `@layer starlight.utils` where `light:sl-hidden`/`dark:sl-hidden` live) otherwise wins over the hide rule regardless of specificity, since layer order always beats specificity across layers — this silently showed both images in every pair at once until `apps/docs/src/styles/flip.css` added an unlayered override re-asserting the hide (unlayered beats layered, no matter the layer). If a future Starlight upgrade changes that reset's layer or selector, re-check this override still wins.

## Hero video

The homepage hero is a short, silent, looping recording of the real app — not a screenshot or an illustration — covering two beats: a HUD search-and-jump (the "instant switching, nothing reloads" pitch, directly demonstrated) and a Settings workspace drag-reorder (undone on camera, showing the mauve drag-and-drop highlight FLIP's design tokens reserve for exactly this). It has a light/dark pair like the screenshots (`night` → `catppuccin-mocha`, `day` → `rose-pine-dawn`). Generating it is a two-step pipeline:

1. **Record** — `apps/web/e2e/showcase/hero-video.spec.ts` (picked up by `bun run docs:screenshots`, same config as the screenshots) runs the tour once per variant, saving raw `.webm` files to a gitignored directory under `apps/web/e2e/showcase/.hero-raw/`.
2. **Process by hand** — trim the dead loading-flash frames at the very start/end, speed up, scale down and encode with ffmpeg, once per variant (see the recipe in `hero-video.spec.ts`'s own comments). There's no one-line script for this step — picking exact trim points needs a human eye, same as reviewing screenshot diffs.

The hero embeds these via `hero.image.html` (a raw-markup escape hatch Starlight's frontmatter supports), not `dark`/`light`, since a video isn't a processable image asset — so the `dark:sl-hidden`/`light:sl-hidden` toggle has to go on the `<video>` tags by hand instead of coming from Starlight's own pair-image handling. `.hero-video`/`.hero-video-fallback` styling lives in `apps/docs/src/styles/flip.css`: both videos are hidden and the matching static screenshot shown instead under `prefers-reduced-motion: reduce`, same mechanism as the screenshot pairs above — and that CSS is deliberately reopened inside Starlight's own `starlight.utils` cascade layer (see the comment there) rather than left unlayered, or the toggle silently shows both videos at once regardless of theme.

Starlight's `hero.image` frontmatter natively supports `dark`/`light` keys instead of `file` for a page that wants a plain image pair — not used here since the homepage hero is a video, but it's the pattern to reach for if a future hero image needs one.
