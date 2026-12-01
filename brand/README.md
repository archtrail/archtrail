# archtrail brand

The mark is an **arch** (architecture) with a **trail** of versions climbing through it to the
current one: older versions fade out at the bottom, the solid amber dot is where you are now.

| Asset                                                            | Use                                                  |
| ---------------------------------------------------------------- | ---------------------------------------------------- |
| [`logo-wordmark.svg`](logo-wordmark.svg)                         | Mark + name, on light backgrounds                    |
| [`logo-wordmark-dark.svg`](logo-wordmark-dark.svg)               | Mark + name, on dark backgrounds                     |
| [`logo-mark.svg`](logo-mark.svg)                                 | Mark alone, on light backgrounds                     |
| [`logo-mark-dark.svg`](logo-mark-dark.svg)                       | Mark alone, on dark backgrounds                      |
| [`app-icon.svg`](app-icon.svg), `app-icon-512.png`               | Favicon, GitHub organization avatar, npm, Docker Hub |
| [`social-preview.svg`](social-preview.svg), `social-preview.png` | GitHub repository social preview (1280 × 640)        |

The viewer draws the mark inline (`packages/viewer/src/templates.ts`) so it follows each
site's accent colour and theme, and builds its favicon from the app icon the same way.

## Colours

| Token        | Hex       | Role                                             |
| ------------ | --------- | ------------------------------------------------ |
| Indigo       | `#4f46e5` | Primary: the arch, links, default viewer accent  |
| Indigo light | `#818cf8` | Primary on dark backgrounds                      |
| Amber        | `#f59e0b` | The trail and the current version; use sparingly |
| Amber light  | `#fbbf24` | Amber on dark or indigo backgrounds              |
| Ink          | `#18181b` | Text on light backgrounds                        |
| Paper        | `#f4f4f5` | Text on dark backgrounds                         |
| Night        | `#0f1115` | Dark backgrounds                                 |

Amber always means "now": the current version, the selected item, the live thing. Keep it off
large surfaces.

## Type

The wordmark is set in [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk) SemiBold
(SIL Open Font License), converted to outlines so the SVGs need no font. The viewer itself uses the
system UI font stack: generated sites stay self-contained and load nothing from font CDNs.

## Usage

- Keep clear space around the mark of at least half its width.
- Do not recolour the trail, rotate, stretch or outline the mark, or put it on busy images.
- Below 24 px use the app icon instead of the bare mark; the trail dots disappear at that size.
- The name is always lowercase: **archtrail**.

## Regenerating the PNGs

The PNGs are screenshots of the SVGs at their exact size, for example with Chrome:

```sh
chrome --headless --hide-scrollbars --window-size=1280,640 --screenshot=social-preview.png social-preview.svg
chrome --headless --hide-scrollbars --default-background-color=00000000 --window-size=512,512 --screenshot=app-icon-512.png app-icon.svg
```
