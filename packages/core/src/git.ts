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
  /** Parent hashes; the first is the branch the commit was made on. */
  parents: string[];
  author: string;
  /** Author email. */
  email: string;
  /** Author date, ISO 8601. */
  date: string;
  /** Full message: subject, blank line, body. */
  message: string;
}

export interface ListCommitsOptions {
  /** @defaultValue `'git'` */
  gitBinary?: string;
  /** Only commits that change these paths (relative to `dir`). */
  paths?: readonly string[];
  /**
   * Only the commits of `head`'s own branch: a merged pull request is its merge commit,
   * not every commit it brought. @defaultValue `false`
   */
  firstParent?: boolean;
}

/**
 * The commits reachable from `head` but not from `base`, newest first, as
 * `git log base..head` lists them; without `base`, all of `head`'s history.
 * Run in `dir`, a directory of the repository.
 */
export async function listCommits(
  dir: string,
  base: string | undefined,
  head: string,
  options: ListCommitsOptions = {},
): Promise<Commit[]> {
  const git = new Git(options.gitBinary ?? 'git', dir);
  const to = await resolveCommit(git, head);
  const range = base === undefined ? to : `${await resolveCommit(git, base)}..${to}`;
  // Fields end with US (0x1f), commits with RS (0x1e): neither appears in a commit message.
  const output = await git.text([
    'log',
    '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%B%x1e',
    ...(options.firstParent ? ['--first-parent'] : []),
    range,
    '--',
    ...(options.paths ?? []),
  ]);
  return output
    .split('\x1e')
    .map((entry) => entry.replace(/^\n/, ''))
    .filter((entry) => entry !== '')
    .map((entry) => {
      const [sha = '', parents = '', author = '', email = '', date = '', message = ''] =
        entry.split('\x1f');
      return {
        sha,
        parents: parents.split(' ').filter(Boolean),
        author,
        email,
        date,
        message: message.trim(),
      };
    });
}

/**
 * Files that differ between `base` and `head`, relative to the repository root, with
 * forward slashes; without `head`, between `base` and the working tree, untracked files
 * included. Renamed files count under both names. Run in `dir`, a directory of the
 * repository.
 */
export async function changedFiles(
  dir: string,
  base: string,
  head?: string,
  options: { gitBinary?: string } = {},
): Promise<string[]> {
  const git = new Git(options.gitBinary ?? 'git', dir);
  const from = await resolveCommit(git, base);
  const to = head === undefined ? [] : [await resolveCommit(git, head)];
  const split = (output: string) => output.split('\0').filter(Boolean);
  const files = split(
    await git.text(['diff', '--name-only', '-z', '--no-renames', from, ...to, '--']),
  );
  if (head === undefined) {
    const root = (await git.text(['rev-parse', '--show-toplevel'])).trim();
    const untracked = new Git(options.gitBinary ?? 'git', root);
    files.push(
      ...split(await untracked.text(['ls-files', '-z', '--others', '--exclude-standard'])),
    );
  }
  return [...new Set(files)].sort();
}
