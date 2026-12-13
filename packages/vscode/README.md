# archtrail for VS Code

Preview architecture diagrams kept as code, and see what your branch changed in them before you open the pull request: the same element-by-element review [archtrail](https://github.com/archtrail/archtrail) posts on pull requests, in the editor.

Reads PlantUML (`.puml`, `.plantuml`, `.pu`), Mermaid (`.mmd`, `.mermaid`), D2 (`.d2`), draw.io (`.drawio`, `.drawio.svg`), Structurizr DSL (`.dsl`) and diagrams in Markdown fences.

## Commands

- **archtrail: Preview Diagram** (button in the editor title): draws the diagram the cursor is in, beside the editor, and redraws as you type. In a Markdown file or a Structurizr workspace, moving the cursor to another diagram or view shows that one.
- **archtrail: Show Architecture Changes**: compares the file with where your branch left the base branch, as a pull request would. For each diagram that changed: what was added, removed or renamed, and the drawings before and after with the changes marked. Unsaved edits count.

Diagrams are also checked when you open and save them: statements archtrail leaves out of the model, and other problems `archtrail validate` reports, are listed in **Problems**.

## Drawing diagrams

Nothing leaves your machine unless you say so.

| Format                | Drawn by                                                        |
| --------------------- | --------------------------------------------------------------- |
| Mermaid               | the preview itself                                              |
| draw.io               | the extension: `.drawio.svg` as it is, `.drawio` as a schematic |
| PlantUML, Structurizr | `archtrail.plantumlJar` (needs Java), else your Kroki server    |
| D2                    | your Kroki server, else the `d2` executable                     |

## Settings

| Setting                       |                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `archtrail.plantumlJar`       | Path to `plantuml.jar`.                                                                                             |
| `archtrail.javaPath`          | Java executable. Default `java`.                                                                                    |
| `archtrail.krokiUrl`          | Your own [Kroki](https://kroki.io) server, e.g. `http://localhost:8000` (`docker run -p 8000:8000 yuzutech/kroki`). |
| `archtrail.allowPublicServer` | Allow kroki.io, which receives every diagram it draws. Off by default.                                              |
| `archtrail.d2Path`            | The `d2` executable. Default `d2`.                                                                                  |
| `archtrail.baseRef`           | What to compare with. Default: the default branch of `origin`, else `main`.                                         |
| `archtrail.validateOnSave`    | List problems on open and save. Default on.                                                                         |

Synonyms and distinct names declared under `elements:` in `architecture.yml` are not read yet: an element renamed with a synonym shows as removed and added.

## Building

```sh
pnpm --filter archtrail build    # dist/extension.cjs, dist/webview.js
pnpm --filter archtrail package  # archtrail-<version>.vsix, needs @vscode/vsce
```

Install the `.vsix` with **Extensions: Install from VSIX…**.
