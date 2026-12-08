import { execFile } from 'node:child_process';
import { dirname, relative } from 'node:path';

/** Runs git in a directory and returns what it writes; rejects when git fails. */
export type RunGit = (cwd: string, args: string[]) => Promise<string>;

export const runGit: RunGit = (cwd, args) =>
  new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'core.quotePath=false', ...args],
      { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stderr.trim() || error.message));
        else resolve(stdout);
      },
    );
  });

/** A file as it is where the branch started. */
export interface BaseFile {
  /** What it was compared with, for people: `main (3f2a1c9)`. */
  base: string;
  /** The file at that commit; `undefined` when it did not exist there. */
  text: string | undefined;
}

/**
 * Reads a file as it was where the current branch left the base: the merge base of the
 * base ref and `HEAD`, as a pull request compares.
 *
 * @param baseRef - A branch, tag or commit; empty for the default branch of `origin`,
 *   else `main`.
 * @throws When the file is not in a git repository or the base does not exist.
 */
export async function readBaseFile(
  file: string,
  baseRef: string,
  git: RunGit = runGit,
): Promise<BaseFile> {
  const cwd = dirname(file);
  const top = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
  const ref = baseRef.trim() || (await defaultBranch(cwd, git));
  let commit: string;
  try {
    commit = (await git(cwd, ['merge-base', '--end-of-options', ref, 'HEAD'])).trim();
  } catch {
    throw new Error(
      `Cannot compare with "${ref}": no such branch, or no history shared with HEAD. Set "archtrail.baseRef".`,
    );
  }
  const path = relative(top, file).replaceAll('\\', '/');
  let text: string | undefined;
  try {
    text = await git(cwd, ['show', `${commit}:${path}`]);
  } catch {
    text = undefined; // new on this branch
  }
  return { base: `${ref} (${commit.slice(0, 7)})`, text };
}

async function defaultBranch(cwd: string, git: RunGit): Promise<string> {
  try {
    const head = (await git(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim();
    if (head) return head;
  } catch {
    // no origin, or origin/HEAD not set
  }
  return 'main';
}
