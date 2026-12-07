---
"@archtrail/cli": minor
"@archtrail/viewer": minor
---

`archtrail hub build` builds one static site for many repositories, listed in `archtrail.hub.yml`: repositories are cloned with a token (private ones included) or their published `architecture.json` is downloaded. The site draws the organization as a site plan (one lane per domain, arrows between systems), gives each system a page with who uses it, what it uses and the diagram and line behind each arrow, lists owners, and searches every system, element, diagram and decision. `hub.json` and each repository's manifest are written next to it.
