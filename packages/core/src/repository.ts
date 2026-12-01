import { execFile } from 'node:child_process';

/** Where a set of diagrams comes from. Every field is optional: git may be missing. */
export interface RepositoryInfo {
  /** Web URL of the `origin` remote, without credentials, e.g. `https://github.com/acme/shop`. */
  url?: string;
  /** Full hash of the checked-out commit. */
  commit?: string;
  /** Checked-out branch, absent on a detached HEAD. */
  branch?: string;
}

/**
 * Reads the remote URL, commit and branch of the git repository containing `dir`.
 * Never throws: whatever git cannot tell is left out.
 */
export async function readRepositoryInfo(
  dir: string,
  options: { gitBinary?: string } = {},
): Promise<RepositoryInfo> {
  const git = (...args: string[]) =>
    new Promise<string | undefined>((resolve) => {
      execFile(options.gitBinary ?? 'git', args, { cwd: dir, windowsHide: true }, (error, stdout) =>
        resolve(error ? undefined : stdout.trim() || undefined),
      );
    });

  const [remote, commit, branch] = await Promise.all([
    git('remote', 'get-url', 'origin'),
    git('rev-parse', 'HEAD'),
    git('symbolic-ref', '--short', '-q', 'HEAD'),
  ]);
  const url = remote === undefined ? undefined : toWebUrl(remote);
  return {
    ...(url !== undefined && { url }),
    ...(commit !== undefined && { commit }),
    ...(branch !== undefined && { branch }),
  };
}

/**
 * Turns a git remote into a web URL and drops credentials, which CI checkouts often
 * embed (`https://x-access-token:…@github.com/…`) and which must never be published.
 *
 * `git@github.com:acme/shop.git` → `https://github.com/acme/shop`. Local paths and
 * unrecognised forms return `undefined`.
 */
export function toWebUrl(remote: string): string | undefined {
  const scp = /^[\w.-]+@([\w.-]+):(?!\/)(.+)$/.exec(remote); // git@host:owner/repo
  if (scp) return clean(`https://${scp[1]}/${scp[2]}`);

  let url: URL;
  try {
    url = new URL(remote);
  } catch {
    return undefined;
  }
  if (!['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol)) return undefined;
  return clean(`https://${url.hostname}${url.pathname}`);
}

function clean(url: string): string {
  return url.replace(/\.git$/, '').replace(/\/+$/, '');
}
