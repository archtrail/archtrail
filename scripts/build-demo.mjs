// Builds the demo site from examples/diagrams into _site.
// Run `pnpm build` first. PlantUML rendering uses, in order of preference:
//   PLANTUML_JAR=/path/to/plantuml.jar   (local, nothing leaves the machine)
//   PLANTUML_SERVER=http://localhost:8080 (a PlantUML server you run)
import { resolve } from 'node:path';
import { discoverDiagrams, readDiagramHistory } from '../packages/core/dist/index.js';
import {
  buildSite,
  javaPlantUmlRenderer,
  serverPlantUmlRenderer,
} from '../packages/viewer/dist/index.js';

const root = resolve(import.meta.dirname, '..');
const { PLANTUML_JAR, PLANTUML_SERVER } = process.env;

const plantuml = PLANTUML_JAR
  ? javaPlantUmlRenderer({ jarPath: PLANTUML_JAR })
  : PLANTUML_SERVER
    ? serverPlantUmlRenderer({ serverUrl: PLANTUML_SERVER })
    : undefined;

const diagramsDir = resolve(root, 'examples/diagrams');
const diagrams = await discoverDiagrams(diagramsDir);
const history = await readDiagramHistory(diagramsDir, diagrams);
if (history.warning) console.warn(history.warning);
const outDir = resolve(root, '_site');
const result = await buildSite({
  diagrams,
  outDir,
  title: 'archtrail demo',
  history: history.versions,
  ...(plantuml && { plantuml }),
});

console.log(`Built ${result.pages} diagram pages and ${result.versions} versions into ${outDir}`);
if (!plantuml) console.warn('PlantUML rendering skipped: set PLANTUML_JAR or PLANTUML_SERVER.');
for (const error of result.errors) console.error(`✗ ${error.path}: ${error.message}`);
if (result.errors.length > 0) process.exitCode = 1;
