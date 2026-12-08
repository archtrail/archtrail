import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { loadConfig } from './config.js';
import type { CliIo } from './io.js';
import { DEFAULT_SOURCE_DIR } from './options.js';

const BEGIN = '<!-- archtrail:begin -->';
const END = '<!-- archtrail:end -->';

/** What every agent is told: the same rules, in each tool's own file. */
export function agentInstructions(source: string, decisions: string | undefined): string {
  return `## Architecture diagrams

This repository keeps its architecture as diagrams in \`${source}\` (Mermaid, PlantUML, D2, draw.io or Structurizr DSL, read by [archtrail](https://github.com/archtrail/archtrail)). Reviewers rely on them, so they must match the code.

When a change adds, removes or rewires a service, a database, a queue, an external system or a dependency between them:

1. Find the diagrams that draw the affected elements: ask the \`archtrail\` MCP server (\`get_element\` lists every diagram with its file and line), or search \`${source}\` for the name.
2. Update those diagrams in the same change. Reuse the exact names other diagrams use: an element links up across diagrams only when its name matches.
3. Check the edited diagrams before committing: the MCP tool \`check_diagrams\` with the files you changed, or \`archtrail validate\`. Fix every error, and every warning about a name that looks like a typo of another.
${decisions ? `4. When the change follows an architectural decision, add or update a record in \`${decisions}\`.\n` : ''}
Do not change diagrams for refactorings that keep the same services and dependencies.`;
}

/** Writes or updates the instructions for AI coding agents, and registers the MCP server. */
export async function initAgents(
  io: CliIo,
  values: { source?: string | undefined; force?: boolean | undefined },
): Promise<number> {
  const config = await loadConfig(io.cwd).catch(() => undefined);
  const toRelative = (path: string) => relative(io.cwd, path).replaceAll('\\', '/') || '.';
  const source = values.source ?? (config?.source ? toRelative(config.source) : DEFAULT_SOURCE_DIR);
  const decisions =
    config?.decisions === false || config?.decisions === undefined
      ? undefined
      : toRelative(config.decisions);
  const body = agentInstructions(source.replace(/\/+$/, ''), decisions);

  for (const file of ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md']) {
    await upsertSection(io, file, body);
  }
  await writeOwnFile(
    io,
    '.cursor/rules/archtrail.mdc',
    `---
description: Keep the architecture diagrams in ${source} in step with the code
globs:
alwaysApply: true
---

${body}
`,
    values.force,
  );
  await addMcpServer(io, '.mcp.json');

  io.stdout(`
Agents now know to update the diagrams in ${source} with the code. The MCP server needs
archtrail on the PATH (npm install -g @archtrail/cli), or change "command" in .mcp.json,
for example to "npx" with args ["--yes", "@archtrail/cli", "mcp"].`);
  return 0;
}

/**
 * Adds the instructions to a Markdown file between archtrail markers, or replaces what is
 * between them, so running init again updates them and leaves the rest of the file alone.
 */
async function upsertSection(io: CliIo, path: string, body: string): Promise<void> {
  const target = resolve(io.cwd, path);
  const section = `${BEGIN}\n${body}\n${END}\n`;
  let current: string | undefined;
  try {
    current = await readFile(target, 'utf8');
  } catch {
    current = undefined;
  }
  if (current === undefined) {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, section);
    io.stdout(`  create  ${path}`);
    return;
  }
  const start = current.indexOf(BEGIN);
  const end = current.indexOf(END);
  if (start >= 0 && end > start) {
    const next =
      current.slice(0, start) + section + current.slice(end + END.length).replace(/^\n/, '');
    if (next === current) {
      io.stdout(`  keep    ${path} (up to date)`);
      return;
    }
    await writeFile(target, next);
    io.stdout(`  update  ${path}`);
    return;
  }
  const separator =
    current === '' ? '' : current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n';
  await writeFile(target, `${current}${separator}${section}`);
  io.stdout(`  update  ${path} (added the archtrail section)`);
}

async function writeOwnFile(
  io: CliIo,
  path: string,
  content: string,
  force: boolean | undefined,
): Promise<void> {
  const target = resolve(io.cwd, path);
  let existed = true;
  try {
    await readFile(target);
  } catch {
    existed = false;
  }
  if (existed && !force) {
    io.stdout(`  skip    ${path} (exists; --force overwrites it)`);
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
  io.stdout(`  ${existed ? 'replace' : 'create '} ${path}`);
}

/** Registers `archtrail mcp` in a `.mcp.json` file, keeping the servers already there. */
async function addMcpServer(io: CliIo, path: string): Promise<void> {
  const target = resolve(io.cwd, path);
  let data: { mcpServers?: Record<string, unknown> } = {};
  let existed = true;
  try {
    data = JSON.parse(await readFile(target, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      io.stderr(`warning: ${path} is not valid JSON: add the archtrail server to it by hand.`);
      return;
    }
    existed = false;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    io.stderr(`warning: ${path} is not a JSON object: add the archtrail server to it by hand.`);
    return;
  }
  data.mcpServers ??= {};
  if ('archtrail' in data.mcpServers) {
    io.stdout(`  keep    ${path} (has an archtrail server)`);
    return;
  }
  data.mcpServers.archtrail = { command: 'archtrail', args: ['mcp'] };
  await writeFile(target, `${JSON.stringify(data, null, 2)}\n`);
  io.stdout(`  ${existed ? 'update ' : 'create '} ${path}`);
}
