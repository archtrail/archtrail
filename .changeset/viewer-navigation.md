---
'@archtrail/viewer': minor
---

The site has tabs for Diagrams, Elements and Decisions, with their counts, when it has more than diagrams. Element and decision pages link back to their list, and their header search opens it, filtered. `elements.html` shows elements as cards with a search and a kind filter, `decisions.html` gets a search, and both keep them in the URL. The index search still finds diagrams by the elements they draw, and links to the same search on the elements page instead of listing elements itself. `/` focuses the search on every page.
