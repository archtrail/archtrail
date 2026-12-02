import { spawn } from 'node:child_process';

/** Runs git commands in one directory. */
export class Git {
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

/** The full hash of the commit `revision` names. */
export async function resolveCommit(git: Git, revision: string): Promise<string> {
  try {
    const hash = await git.text([
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${revision}^{commit}`,
    ]);
    return hash.trim();
  } catch (error) {
    throw new Error(`Not a commit in this repository: ${revision}`, { cause: error });
  }
}

/**
 * The best common ancestor of two revisions, as `git merge-base` finds it: where a branch
 * started from another one. Run in `dir`, a directory of the repository.
 *
 * @throws When either revision is not a commit, or they share no history.
 */
export async function mergeBase(
  dir: string,
  a: string,
  b: string,
  options: { gitBinary?: string } = {},
): Promise<string> {
  const git = new Git(options.gitBinary ?? 'git', dir);
  const [first, second] = [await resolveCommit(git, a), await resolveCommit(git, b)];
  try {
    return (await git.text(['merge-base', first, second])).trim();
  } catch (error) {
    throw new Error(`${a} and ${b} have no common history`, { cause: error });
  }
}

/** A commit, as {@link listCommits} reads it. */
export interface Commit {
  sha: string;
  author: string;
  /** Author date, ISO 8601. */
  date: string;
  /** Full message: subject, blank line, body. */
  message: string;
}

/**
 * The commits reachable from `head` but not from `base`, newest first, as
 * `git log base..head` lists them. Run in `dir`, a directory of the repository.
 * With `paths`, only commits that touch them.
 */
export async function listCommits(
  dir: string,
  base: string,
  head: string,
  options: { gitBinary?: string; paths?: readonly string[] } = {},
): Promise<Commit[]> {
  const git = new Git(options.gitBinary ?? 'git', dir);
  const [from, to] = [await resolveCommit(git, base), await resolveCommit(git, head)];
  // Fields end with US (0x1f), commits with RS (0x1e): neither appears in a commit message.
  const output = await git.text([
    'log',
    '--format=%H%x1f%an%x1f%aI%x1f%B%x1e',
    `${from}..${to}`,
    '--',
    ...(options.paths ?? []),
  ]);
  return output
    .split('\x1e')
    .map((entry) => entry.replace(/^\n/, ''))
    .filter((entry) => entry !== '')
    .map((entry) => {
      const [sha = '', author = '', date = '', message = ''] = entry.split('\x1f');
      return { sha, author, date, message: message.trim() };
    });
}
