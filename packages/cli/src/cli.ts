import { readFileSync } from 'node:fs';
import { BITBUCKET_HELP, bitbucketCommand } from './bitbucket.js';
import { BUILD_HELP, buildCommand } from './build.js';
import { DIFF_HELP, diffCommand } from './diff.js';
import { GITLAB_HELP, gitlabCommand } from './gitlab.js';
import { HUB_HELP, hubCommand } from './hub.js';
import { INIT_HELP, initCommand } from './init.js';
import { type CliIo, UsageError } from './io.js';
import { MCP_HELP, mcpCommand } from './mcp.js';
import { NOTIFY_HELP, notifyCommand } from './notify.js';
import { REPORT_HELP, reportCommand } from './report.js';
import { SERVE_HELP, serveCommand } from './serve.js';
import { VALIDATE_HELP, validateCommand } from './validate.js';

export const HELP = `Usage: archtrail <command> [options]

Commands:
  init              Set up archtrail in the current directory
  build [dir]       Build a static site from architecture diagrams
  serve [dir]       Preview the site locally, rebuilding on every change
  validate [dir]    Check diagrams for problems, without building
  diff <base>       Show architecture changes since <base> (e.g. main, v1.0..v2.0)
  report [range]    Audit trail: every change per diagram, with pull requests and approvals
  notify <event>    Send a webhook event (architecture.changed, …) to any automation tool
  hub build         Build one site for many repositories: systems, dependencies, owners
  gitlab comment    Comment on a GitLab merge request with its architecture changes
  bitbucket comment Comment on a Bitbucket pull request with its architecture changes
  mcp [dir]         Answer AI coding agents' questions about the architecture (MCP server)

Options:
  -h, --help        Show help (also: archtrail <command> --help)
  -v, --version     Show the version

Docs: https://archtrail.github.io/archtrail/`;

type Command = (args: string[], io: CliIo) => Promise<number>;

const COMMANDS: Record<string, { run: Command; help: string }> = {
  init: { run: initCommand, help: INIT_HELP },
  build: { run: buildCommand, help: BUILD_HELP },
  serve: { run: serveCommand, help: SERVE_HELP },
  validate: { run: validateCommand, help: VALIDATE_HELP },
  diff: { run: diffCommand, help: DIFF_HELP },
  report: { run: reportCommand, help: REPORT_HELP },
  notify: { run: (args, io) => notifyCommand(args, io, version()), help: NOTIFY_HELP },
  hub: { run: (args, io) => hubCommand(args, io, version()), help: HUB_HELP },
  gitlab: { run: (args, io) => gitlabCommand(args, io, version()), help: GITLAB_HELP },
  bitbucket: {
    run: (args, io) => bitbucketCommand(args, io, version()),
    help: BITBUCKET_HELP,
  },
  mcp: { run: (args, io) => mcpCommand(args, io, version()), help: MCP_HELP },
};

/** Runs the CLI with `argv` (without the node and script paths) and returns the exit code. */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  const [first, ...rest] = argv;

  if (first === undefined) {
    io.stderr(HELP);
    return 2;
  }
  if (first === '-h' || first === '--help') {
    io.stdout(HELP);
    return 0;
  }
  if (first === '-v' || first === '--version') {
    io.stdout(version());
    return 0;
  }
  if (first === 'help') {
    io.stdout((rest[0] !== undefined && COMMANDS[rest[0]]?.help) || HELP);
    return 0;
  }

  const command = COMMANDS[first];
  if (!command) {
    io.stderr(`Unknown command: ${first}\n\n${HELP}`);
    return 2;
  }

  try {
    return await command.run(rest, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`${error.message}\nRun \`archtrail ${first} --help\` for usage.`);
      return 2;
    }
    io.stderr(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

function version(): string {
  // ../package.json resolves the same from src/ (tests) and dist/ (published).
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  return String(pkg.version);
}
