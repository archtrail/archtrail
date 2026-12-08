// Bundles the extension and the preview panel's script, and copies what the package ships.
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const require = createRequire(import.meta.url);

await mkdir(here('dist'), { recursive: true });

const shared = {
  bundle: true,
  minify: true,
  sourcemap: false,
  logLevel: 'warning',
  // The sources, not the built package: no `pnpm build` needed first.
  alias: { '@archtrail/core': here('../core/src/index.ts') },
};

await Promise.all([
  build({
    ...shared,
    entryPoints: [here('src/extension.ts')],
    outfile: here('dist/extension.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode'],
  }),
  build({
    ...shared,
    entryPoints: [here('src/webview/main.ts')],
    outfile: here('dist/webview.js'),
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  }),
  copyFile(require.resolve('mermaid/dist/mermaid.min.js'), here('dist/mermaid.min.js')),
  copyFile(here('../../LICENSE'), here('LICENSE')),
  copyFile(here('../../brand/app-icon-512.png'), here('media/icon.png')),
]);
