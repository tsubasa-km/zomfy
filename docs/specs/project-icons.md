---
type: Spec
title: A project's mark is its own icon
description: "The daemon finds an icon in the project's folder (a favicon, an app icon, a logo) and every place that draws the project's mark shows it, falling back to the coloured initials; Project Settings picks another image or the initials, or goes back to automatic."
status: stable
x-zomfy-implementation: in-progress
tags: [desktop, daemon, projects, sidebar, settings]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T13:00:00Z" }
---

# Problem

A project's mark is two letters on one of eight colours, so projects look alike. Most have an image of their
own in their folder. The person (2026-12-07): "プロジェクトのアイコンをプロジェクト配下のアイコンっぽい画像
(faviconなど)を読み込むようにしたい。プロジェクトの設定からアイコンを変えられるようにしたい。"

# What it does

## Finding it

The daemon of the host that has the project looks in the project's folder and in the packages one and two
folders below it (`apps/web`), in well-known places: the folder itself, `public`, `static`, `app`, `src/app`,
`src-tauri/icons`, `assets`, `.idea` and a few like them. It never reads whole trees; it leaves out
`node_modules`, build output, hidden folders, links, and whatever git ignores.

Between images equally deep, the best is, in this order: a **favicon**, an app **icon**, a touch icon, a **logo**, an IDE's project icon;
one two folders deeper gives way to the project's own app icon. Readable at 16–20 px (SVG, or 32 px and up) first. Only a **square** image
is taken by itself: a wide logo is unreadable that small. Pinned-tab masks, banners and the like are left out.

PNG, SVG, ICO, WebP and JPEG up to 256 KB count, told by their bytes, not their names. They are sent as
`data:` URLs, the cap shared with web pages' icons (`packages/daemon/src/favicons.ts`).

## Showing it

- Everywhere the mark is: sidebar cards, thread rows that name their project, the pane header and its project
  menu, the marks of tabs from other projects. The phone app draws no project marks.
- The image takes the mark's place and size, on a white tile as connectors' icons have, so a dark one reads
  in the dark theme. Until it is known, or with none, the coloured initials show as before.
- It is only ever an `<img>`: an SVG's scripts and links do not run.
- A project on several hosts: the first of its locations whose folder has one.
- The window asks once per project and again when its host comes back, its folder or choice changes, or the
  window is focused half an hour later. The daemon looks again at most every ten minutes. The lists never wait.

## Choosing it

Project Settings has an **Icon** row: small tiles to click, the one in use ringed. The images found (wide ones
too, last), the initials, and a tile that takes an image file on the project's host (a path, or Browse…).
`Automatic` goes back to what Zomfy finds. It is saved with Save, on the project (`Project.icon`: unset is
automatic). With several hosts, the choice made last is the only one. A chosen file that is gone: automatic.

# Acceptance checks

- A project with `public/favicon.svg` shows it in the sidebar and in its pane's header; one with none, its initials.
- An icon in a git-ignored folder or `node_modules` is not found; `apps/web/public/favicon.ico` is.
- Picking another tile, the initials or a file and saving changes the mark everywhere; Automatic brings it back.
- A file that is not an image is refused in the row, with the reason.
- Unit tests cover the search order, the skipped places, squareness, the size cap and the choice.
