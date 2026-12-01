import { spawn } from 'node:child_process';
import { parseDiagramFile } from './parse.js';
import type { DiagramSource } from './types.js';

/** One committed version of a diagram. */
export interface DiagramVersion {
  /** Full commit hash. */
  commit: string;
  /** Author date, ISO 8601. */
  date: string;
  author: string;
  /** First line of the commit message. */
  subject: string;
  /** Diagram code at this commit, normalised like {@link DiagramSource.code}. */
  code: string;
}

export type HistoryStatus =
  /** Full history was read. */
  | 'complete'
  /** The repository is a shallow clone: older versions are missing. */
  | 'shallow'
  /** No history could be read: not a git repository, or git is not installed. */
  | 'unavailable';

export interface DiagramHistory {
  status: HistoryStatus;
  /** Human-readable explanation when `status` is not `'complete'`. */
  warning?: string;
  /**
   * Versions per diagram id, newest first. Only commits that changed the diagram are
   * listed: a commit that touched the file but left this diagram's code as it was is
   * skipped. Diagrams that were never committed have an empty list.
   */
  versions: Map<string, DiagramVersion[]>;
}

export interface HistoryOptions {
  /** @defaultValue `'git'` */
  gitBinary?: string;
}

const FIELD = '\x1f';
const RECORD = '\x1e';

/**
 * Reads the git history of every diagram.
 *
 * Renames are followed. For Markdown files with several diagram blocks, each block is
 * matched by its position in the file, so a block's history starts at the commit that
 * added it.
 *
 * Never throws for a missing repository or a shallow clone: it returns what it could
 * read, with a `status` and a `warning` that explain the gap.
 *
 * @param rootDir - The directory the diagrams were discovered in.
 * @param diagrams - Diagrams as returned by `discoverDiagrams(rootDir)`.
 */
export async function readDiagramHistory(
  rootDir: string,
  diagrams: readonly DiagramSource[],
  options: HistoryOptions = {},
): Promise<DiagramHistory> {
  const git = new Git(options.gitBinary ?? 'git', rootDir);
  const versions = new Map<string, DiagramVersion[]>(diagrams.map((d) => [d.id, []]));

  let shallow: boolean;
  try {
    if ((await git.text(['rev-parse', '--is-inside-work-tree'])).trim() !== 'true') {
      throw new Error('not inside a work tree');
    }
    shallow = (await git.text(['rev-parse', '--is-shallow-repository'])).trim() === 'true';
  } catch {
    return {
      status: 'unavailable',
      warning: `No version history: ${rootDir} is not inside a git repository, or git is not installed.`,
      versions,
    };
  }

  // Diagrams of the same file, in file order: the n-th one is the n-th block.
  const byPath = new Map<string, DiagramSource[]>();
  for (const diagram of diagrams) {
    const group = byPath.get(diagram.path);
    if (group) group.push(diagram);
    else byPath.set(diagram.path, [diagram]);
  }

  for (const [path, fileDiagrams] of byPath) {
    const commits = await readFileLog(git, path);
    if (commits.length === 0) continue;

    const contents = await git.blobs(commits.map((c) => `${c.commit}:${c.pathAtCommit}`));

    // Oldest first, so "unchanged since the previous version" is easy to detect.
    const perDiagram = fileDiagrams.map((): DiagramVersion[] => []);
    for (let i = commits.length - 1; i >= 0; i--) {
      const commit = commits[i];
      const content = contents[i];
      if (!commit || content === undefined) continue;

      // Parse with today's path, so the result lines up with today's diagrams.
      const blocks = parseDiagramFile(path, content);
      fileDiagrams.forEach((_, index) => {
        const code = blocks[index]?.code;
        const list = perDiagram[index];
        if (code === undefined || !list || list.at(-1)?.code === code) return;
        list.push({
          commit: commit.commit,
          date: commit.date,
          author: commit.author,
          subject: commit.subject,
          code,
        });
      });
    }

    fileDiagrams.forEach((diagram, index) => {
      versions.set(diagram.id, (perDiagram[index] ?? []).reverse());
    });
  }

  return shallow
    ? {
        status: 'shallow',
        warning:
          'Version history is incomplete: the repository is a shallow clone. ' +
          'In GitHub Actions, set `fetch-depth: 0` on actions/checkout to include full history.',
        versions,
      }
    : { status: 'complete', versions };
}

interface LogEntry {
  commit: string;
  date: string;
  author: string;
  subject: string;
  /** Path relative to the repository root at that commit (it changes across renames). */
  pathAtCommit: string;
}

/** Commits that touched `path`, newest first, following renames. */
async function readFileLog(git: Git, path: string): Promise<LogEntry[]> {
  const output = await git.text([
    'log',
    '--follow',
    '--no-color',
    '--no-ext-diff',
    `--format=${RECORD}%H${FIELD}%aI${FIELD}%an${FIELD}%s`,
    '--name-only',
    '--',
    path,
  ]);

  const entries: LogEntry[] = [];
  for (const record of output.split(RECORD)) {
    const [header = '', ...rest] = record.split('\n');
    const [commit, date, author, subject] = header.split(FIELD);
    const pathAtCommit = rest.map((line) => line.trim()).find((line) => line !== '');
    if (commit && date && author !== undefined && pathAtCommit) {
      // Newer git versions print UTC as `Z`, older ones as `+00:00`: keep one form.
      const isoDate = date.replace(/Z$/, '+00:00');
      entries.push({ commit, date: isoDate, author, subject: subject ?? '', pathAtCommit });
    }
  }
  return entries;
}

class Git {
  constructor(
    private readonly binary: string,
    private readonly cwd: string,
  ) {}

  async text(args: string[]): Promise<string> {
    return (await this.run(args)).toString('utf8');
  }

  /**
   * Reads many `<commit>:<path>` objects with one `git cat-file --batch` process.
   * Missing objects come back as `undefined`.
   */
  async blobs(specs: readonly string[]): Promise<(string | undefined)[]> {
    if (specs.length === 0) return [];
    const output = await this.run(['cat-file', '--batch'], `${specs.join('\n')}\n`);

    const results: (string | undefined)[] = [];
    let offset = 0;
    for (let i = 0; i < specs.length; i++) {
      const newline = output.indexOf(0x0a, offset);
      if (newline < 0) break;
      const header = output.toString('utf8', offset, newline);
      offset = newline + 1;

      const match = /^\S+ blob (\d+)$/.exec(header);
      if (!match) {
        results.push(undefined); // "<spec> missing", or not a blob
        continue;
      }
      const size = Number(match[1]);
      results.push(output.toString('utf8', offset, offset + size));
      offset += size + 1; // content is followed by a newline
    }
    return results;
  }

  private run(args: string[], input?: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.binary, ['-c', 'core.quotePath=false', ...args], {
        cwd: this.cwd,
        // Only cat-file reads stdin. Other commands may exit before reading it, and
        // writing to their closed stdin would fail with EPIPE.
        stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk));
      child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve(Buffer.concat(stdout));
        else
          reject(
            new Error(
              `git ${args[0]} failed (exit ${code}): ${Buffer.concat(stderr).toString().trim()}`,
            ),
          );
      });
      if (input !== undefined && child.stdin) {
        // A failed write surfaces as a non-zero exit code in 'close'; do not crash on it.
        child.stdin.on('error', () => {});
        child.stdin.end(input);
      }
    });
  }
}
