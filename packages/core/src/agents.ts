/**
 * Recognizes commits made by AI coding agents, so reviewers know which diagram changes
 * an agent made. An agent is recognized as the commit's author or in a
 * `Co-authored-by:` trailer, by the names and addresses the agents commit with.
 */

export interface KnownAgent {
  /** Shown to reviewers, e.g. `Claude`. */
  name: string;
  /** Tested against `Name <email>` of the author and of every co-author. */
  pattern: RegExp;
}

/** Agents recognized without any configuration. */
export const KNOWN_AGENTS: readonly KnownAgent[] = [
  { name: 'Claude', pattern: /^claude\b.*|<noreply@anthropic\.com>/i },
  {
    name: 'GitHub Copilot',
    pattern: /^copilot\b|copilot-swe-agent|\+copilot@users\.noreply\.github\.com/i,
  },
  { name: 'Cursor', pattern: /^cursor agent\b|<cursoragent@cursor\.com>/i },
  { name: 'Codex', pattern: /^codex\b|chatgpt-codex-connector|<codex@openai\.com>/i },
  { name: 'Devin', pattern: /devin-ai-integration/i },
  { name: 'Jules', pattern: /google-labs-jules/i },
  { name: 'Gemini', pattern: /gemini-code-assist|^gemini\b/i },
  { name: 'Amazon Q', pattern: /amazon-q-developer/i },
  { name: 'Aider', pattern: /\(aider\)/i },
];

export interface CommitPeople {
  /** Author name. */
  author: string;
  /** Author email, when known. */
  email?: string;
  /** Full message, for `Co-authored-by:` trailers. */
  message: string;
}

const CO_AUTHOR = /^co-authored-by:\s*(.+?)\s*$/gim;

/**
 * The agents that made or co-authored a commit, by name, in the order of
 * {@link KNOWN_AGENTS} then `extra`.
 *
 * @param extra - More agents, as text to find in `Name <email>` (case-insensitive), such
 *   as the bot account of an in-house agent. Shown under that text.
 */
export function agentsOf(commit: CommitPeople, extra: readonly string[] = []): string[] {
  const people = [
    commit.email === undefined ? commit.author : `${commit.author} <${commit.email}>`,
    ...[...commit.message.matchAll(CO_AUTHOR)].map((match) => match[1] as string),
  ];
  const found: string[] = [];
  for (const agent of KNOWN_AGENTS) {
    if (people.some((person) => agent.pattern.test(person))) found.push(agent.name);
  }
  for (const text of extra) {
    const wanted = text.toLowerCase();
    if (wanted !== '' && people.some((person) => person.toLowerCase().includes(wanted))) {
      found.push(text);
    }
  }
  return [...new Set(found)];
}
