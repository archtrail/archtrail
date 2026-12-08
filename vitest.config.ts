import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (pkg: string) =>
  fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  // Tests run against the sources of sibling packages, so they need no prior `pnpm build`.
  resolve: {
    alias: {
      '@archtrail/core': source('core'),
      '@archtrail/viewer': source('viewer'),
      '@archtrail/hub': source('hub'),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: [
        // VS Code glue: it runs only inside the editor.
        'packages/vscode/src/extension.ts',
        'packages/vscode/src/webview/**',
        // React components and plugin wiring: they run only inside a Backstage app.
        'packages/backstage/src/components/**',
        'packages/backstage/src/{index,plugin}.ts',
      ],
      reporter: ['text', 'html', 'lcov'],
      // The roadmap asks for at least 70%. These sit above it with a margin, so a
      // drop in coverage fails CI before it gets anywhere near the floor.
      thresholds: {
        statements: 90,
        branches: 75,
        functions: 85,
        lines: 90,
      },
    },
  },
});
