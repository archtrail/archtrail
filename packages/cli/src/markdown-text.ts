/**
 * Escapes text for Markdown, so a label cannot add links, emphasis or HTML, nor mention
 * anyone: a zero-width space after `@` keeps GitHub from notifying whom it names.
 */
export function mdText(value: string): string {
  return value
    .replace(/[\\`*_[\]<>|#~!]/g, '\\$&')
    .replace(/@(?=[A-Za-z\d])/g, '@​')
    .replace(/\r?\n/g, ' ');
}

/** Text inside a code span: backticks cannot be escaped there. */
export function code(value: string): string {
  return value.replaceAll('`', "'");
}

/** A GitHub user or team stays a mention; anything else is plain text. */
export function mention(value: string): string {
  return /^@[A-Za-z\d](?:[A-Za-z\d-]{0,38})(?:\/[A-Za-z\d._-]{1,100})?$/.test(value)
    ? value
    : mdText(value);
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}
