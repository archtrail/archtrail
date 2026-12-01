# archtrail brand

The mark is an **arch** (architecture) drawn as a **trail of commits**: each version is a dot on
the arch, older ones smaller and fainter, growing toward the current version, the amber node at
the end.

Below 24 px single commits are no longer visible, so the small mark draws the arch as one stroke
that fades toward the past, ending in the same amber node.

| Asset                                                            | Use                                           |
| ---------------------------------------------------------------- | --------------------------------------------- |
| [`logo-wordmark.svg`](logo-wordmark.svg)                         | Mark + name, on light backgrounds             |
| [`logo-wordmark-dark.svg`](logo-wordmark-dark.svg)               | Mark + name, on dark backgrounds              |
| [`logo-mark.svg`](logo-mark.svg)                                 | Mark alone, on light backgrounds              |
| [`logo-mark-dark.svg`](logo-mark-dark.svg)                       | Mark alone, on dark backgrounds               |
| [`logo-mark-small.svg`](logo-mark-small.svg), `-dark`            | Mark at 24 px and below                       |
| [`app-icon.svg`](app-icon.svg), `app-icon-512.png`               | GitHub organization avatar, npm, Docker Hub   |
| [`favicon.svg`](favicon.svg)                                     | Favicons and other icons at 32 px and below   |
| [`social-preview.svg`](social-preview.svg), `social-preview.png` | GitHub repository social preview (1280 × 640) |

The viewer draws the mark inline (`packages/viewer/src/templates.ts`) so it follows each
site's accent colour and theme, and builds its favicon from `favicon.svg` the same way.

## Colours

| Token        | Hex       | Role                                            |
| ------------ | --------- | ----------------------------------------------- |
| Indigo       | `#4f46e5` | Primary: the arch, links, default viewer accent |
| Indigo light | `#818cf8` | Primary on dark backgrounds                     |
| Amber        | `#f59e0b` | The current version node; use sparingly         |
| Amber light  | `#fbbf24` | Amber on dark or indigo backgrounds             |
| Ink          | `#18181b` | Text on light backgrounds                       |
| Paper        | `#f4f4f5` | Text on dark backgrounds                        |
| Night        | `#0f1115` | Dark backgrounds                                |

Amber always means "now": the current version, the selected item, the live thing. Keep it off
large surfaces.

## Type

The wordmark is set in [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk) SemiBold
(SIL Open Font License), converted to outlines so the SVGs need no font. The viewer itself uses the
system UI font stack: generated sites stay self-contained and load nothing from font CDNs.

## Usage

- Keep clear space around the mark of at least half its width.
- Do not recolour the node, reorder the commits, rotate, stretch or outline the mark, or put it
  on busy images.
- Below 24 px use the small mark or `favicon.svg`.
- The name is always lowercase: **archtrail**.

## Regenerating the PNGs

The PNGs are screenshots of the SVGs at their exact size, for example with Chrome:

```sh
chrome --headless --hide-scrollbars --window-size=1280,640 --screenshot=social-preview.png social-preview.svg
chrome --headless --hide-scrollbars --default-background-color=00000000 --window-size=512,512 --screenshot=app-icon-512.png app-icon.svg
```
