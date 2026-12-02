/** How issue keys are found and linked. */
export interface TicketOptions {
  /**
   * Project keys to look for, e.g. `['PAY', 'OPS']`. Without them every key-shaped word
   * counts, which also matches words like `UTF-8`.
   */
  projects?: readonly string[];
}

/** A Jira-style key: project, dash, number (Jira, Linear, YouTrack, Shortcut…). */
const KEY = /(?<![\w-])([A-Z][A-Z\d_]{1,19})-([1-9]\d{0,8})(?![\w-])/g;

/** True for a well-formed issue key such as `PAY-123`. */
export function isTicketKey(value: string): boolean {
  return /^[A-Z][A-Z\d_]{1,19}-[1-9]\d{0,8}$/.test(value);
}

/**
 * Issue keys mentioned in commit messages, pull request titles or any other text, each
 * once, in the order they first appear.
 */
export function findTicketKeys(texts: readonly string[], options: TicketOptions = {}): string[] {
  const projects = options.projects && new Set(options.projects.map((p) => p.toUpperCase()));
  const keys = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(KEY)) {
      if (projects && !projects.has(match[1] as string)) continue;
      keys.add(match[0]);
    }
  }
  return [...keys];
}

/**
 * The link for an issue key, from a template such as
 * `https://acme.atlassian.net/browse/{key}`. `{project}` and `{number}` are the two parts
 * of the key.
 */
export function ticketUrl(template: string, key: string): string {
  const [project = '', number = ''] = key.split('-');
  return template
    .replaceAll('{key}', encodeURIComponent(key))
    .replaceAll('{project}', encodeURIComponent(project))
    .replaceAll('{number}', encodeURIComponent(number));
}
