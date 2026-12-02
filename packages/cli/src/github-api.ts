import type { CliIo } from './io.js';

/** Just enough of the GitHub REST API for the report: GET requests with a token. */
export interface GitHubApi {
  /** `owner/name`. */
  repository: string;
  get<T>(path: string): Promise<T>;
}

/**
 * A client for the repository in `GITHUB_REPOSITORY` (or `repository`), with the token in
 * `GITHUB_TOKEN`, as in GitHub Actions. `undefined` without both.
 */
export function gitHubApi(io: CliIo, repository?: string): GitHubApi | undefined {
  const token = io.env.GITHUB_TOKEN;
  const repo = repository ?? io.env.GITHUB_REPOSITORY;
  if (!token || !repo) return undefined;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Not a GitHub repository: ${repo}`);
  const api = (io.env.GITHUB_API_URL ?? 'https://api.github.com').replace(/\/+$/, '');
  return {
    repository: repo,
    async get<T>(path: string): Promise<T> {
      const response = await fetch(`${api}/repos/${repo}${path}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'archtrail',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        throw new Error(`GitHub API ${path} responded with HTTP ${response.status}`);
      }
      return (await response.json()) as T;
    },
  };
}
