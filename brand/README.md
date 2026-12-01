# archtrail brand

archtrail presents diagrams the way architects present drawings: graphite on drafting film, a
blue drafting grid, sheet numbers, a title block, and changes marked in **redline**, the red ink
used to mark revisions on a drawing set. The visual direction is called Redline.

The mark is an **arch** drawn as a **trail of commits**: each version is a graphite dot on the
arch, older ones smaller and fainter, growing toward the current version, the red node at the end.
Below 24 px single commits are no longer visible, so the small mark draws the arch as one stroke
that fades toward the past, ending in the same red node.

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
site's theme, and builds its favicon from `favicon.svg` with the node in the site's accent.

## Colours

| Token          | Light     | Dark      | Role                                                        |
| -------------- | --------- | --------- | ----------------------------------------------------------- |
| Graphite       | `#1d2124` | `#e4e2da` | Linework, text, the commits in the mark                     |
| Drafting film  | `#f3f4f1` | `#14171a` | Page background                                             |
| Sheet          | `#fbfbf9` | `#1a1e21` | Cards, panels, title block                                  |
| Lead           | `#61686c` | `#959b9f` | Secondary text and labels                                   |
| Non-photo blue | `#6ea0b9` | `#8cbed2` | The drafting grid only, at 16–30 % opacity                  |
| Redline        | `#d23a26` | `#ff6b52` | "Now": the current revision, the selection, links, the node |

Redline is the only colour. It always means "now" or "changed", like red ink on a print: keep it
off large surfaces and never use it for decoration. Sites can change it with `themeColor`; the
rest of the palette stays graphite and paper.

## Type

| Face                                                             | Use                                                                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [Archivo](https://fonts.google.com/specimen/Archivo), variable   | Headings and text; condensed (`font-stretch: 78%`), uppercase and tracked for drafting labels |
| [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono) | Paths, commit hashes, dates, title block values                                               |

Both are under the SIL Open Font License and ship with the viewer in
`packages/viewer/assets/fonts`, so generated sites load nothing from a font CDN. The wordmark is
Archivo Bold, converted to outlines so the SVGs need no font.

## Drafting conventions used in the viewer

- **Grid bubbles** (A, B, C) for sections, with a dash-dot axis line.
- **Sheet numbers** (A-101, A-102) on every diagram card.
- **Title block** in the footer: project, sheets, sections.
- **Revision triangles** numbered from the oldest version; the current one is filled red.
- **Revision clouds** for changed components, once diagrams show diffs.

## Usage

- Keep clear space around the mark of at least half its width.
- Do not recolour the node, reorder the commits, rotate, stretch or outline the mark, or put it
  on busy images. On dark backgrounds use the `-dark` files.
- Below 24 px use the small mark or `favicon.svg`.
- The name is always lowercase: **archtrail**.

## Regenerating the PNGs

The PNGs are screenshots of the SVGs at their exact size, for example with Chrome:

```sh
chrome --headless --hide-scrollbars --window-size=1280,640 --screenshot=social-preview.png social-preview.svg
chrome --headless --hide-scrollbars --default-background-color=00000000 --window-size=512,512 --screenshot=app-icon-512.png app-icon.svg
```
