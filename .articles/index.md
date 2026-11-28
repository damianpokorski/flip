---
title: FLIP
description: Fast Local Iframe Panel(s) - one window for every service on your network.
template: splash
hero:
  tagline: Put every service on your network behind one window, grouped into workspaces, switchable without ever reloading a frame.
  image:
    html: |
      <video class="hero-video light:sl-hidden" autoplay muted loop playsinline aria-hidden="true">
        <source src="/flip/hero/dashboard-tour.webm" type="video/webm" />
        <source src="/flip/hero/dashboard-tour.mp4" type="video/mp4" />
      </video>
      <video class="hero-video dark:sl-hidden" autoplay muted loop playsinline aria-hidden="true">
        <source src="/flip/hero/dashboard-tour-day.webm" type="video/webm" />
        <source src="/flip/hero/dashboard-tour-day.mp4" type="video/mp4" />
      </video>
      <img src="/flip/screenshots/dashboard.png" alt="The FLIP dashboard: workspaces on the spine, services in the sidebar, the selected service in the frame." class="hero-video-fallback light:sl-hidden" />
      <img src="/flip/screenshots/dashboard-day.png" alt="The FLIP dashboard: workspaces on the spine, services in the sidebar, the selected service in the frame." class="hero-video-fallback dark:sl-hidden" />
  actions:
    - text: Get started
      link: /flip/getting-started/install-with-docker/
      icon: right-arrow
    - text: View on GitHub
      link: https://github.com/damianpokorski/flip
      variant: minimal
---

## Why FLIP

- **Instant switching.** Every service stays loaded in the background, so moving between them never reloads or logs you out.
- **Find anything in a keystroke.** Press the backtick key to search every service across every workspace.
- **Plain YAML config.** One human-editable file with your comments preserved, live-synced to every open tab.
- **Latency-aware health.** See at a glance what is fast, slow or down.

## Start here

1. [Install FLIP with Docker](/flip/getting-started/install-with-docker/)
2. [Add your first service](/flip/getting-started/first-service/)
3. [Replace your browser tabs](/flip/guides/replace-your-bookmarks/)
