---
"@archtrail/core": minor
"@archtrail/viewer": minor
"@archtrail/cli": minor
---

Diagram ids, and so page URLs, include the file extension: `payments/checkout.mmd` is `payments-checkout-mmd`, its page `d/payments-checkout-mmd.html`. Two files that share a name (`api.mmd`, `api.puml`) no longer compete for one id, so adding a file never moves the page of another. Every page URL changes once with this release: links to `d/<id>.html` from outside the site need updating; links between diagrams, pages and decisions follow by themselves.

Also, found by testing the CLI end to end:

- `diff --images` marks added, removed and changed messages of PlantUML sequence diagrams again. PlantUML 1.2025 names their participants by alias (`data-participant-1`), which was not read, so no message was ever marked.
- `validate` checks the syntax of diagrams that only miss required metadata, instead of reporting syntax errors only after the metadata is fixed.
- A `.drawio` file that is cut off is an error, instead of an empty page.
- Render errors point to the line the renderer names (PlantUML, Mermaid, D2), and PlantUML syntax errors read as one sentence.
- A known decision status is written in lower case (`Accepted` and `accepted` are both `accepted`, `Superseded by …` is `superseded by …`), so records in either style read the same in reports, the hub and the manifest. Other statuses stay as written.
- D2 renders are cached even when no PlantUML renderer is configured, and `build` says how many D2 diagrams it rendered and took from the cache.
- `build` says "1 diagram page", and prints PlantUML cache numbers only when there was PlantUML to render. The config file `init` writes links to the configuration reference.
- Unknown options are reported without Node's advice about `--`.
