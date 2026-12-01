import { appendFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { ValidationIssue } from '@archtrail/core';
import type { CliIo } from './io.js';

/**
 * Formats an issue as a GitHub Actions workflow command. In a workflow run it becomes an
 * annotation: listed on the run, and shown inline on the pull request when the line is
 * part of the diff.
 *
 * @param file - Path of the file relative to the repository root, with forward slashes.
 */
export function annotation(issue: ValidationIssue, file: string): string {
  const properties = [
    `file=${escapeProperty(file)}`,
    ...(issue.line === undefined ? [] : [`line=${issue.line}`]),
    `title=${escapeProperty(`archtrail ${issue.rule}`)}`,
  ];
  const command = issue.severity === 'info' ? 'notice' : issue.severity;
  return `::${command} ${properties.join(',')}::${escapeData(issue.message)}`;
}

/**
 * Path of `file` as GitHub expects it in annotations: relative to the workspace (the
 * repository root in a workflow), with forward slashes.
 */
export function workspacePath(file: string, io: CliIo): string {
  const workspace = io.env.GITHUB_WORKSPACE ? resolve(io.cwd, io.env.GITHUB_WORKSPACE) : io.cwd;
  const rel = relative(workspace, file);
  const inside = rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  return (inside ? rel : file).split(sep).join('/');
}

/**
 * Appends Markdown to the job summary of the current GitHub Actions step. Does nothing
 * outside GitHub Actions. A summary that cannot be written only produces a warning: it
 * must never fail a build.
 */
export async function writeJobSummary(markdown: string, io: CliIo): Promise<void> {
  const file = io.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  try {
    await appendFile(file, `${markdown.trimEnd()}\n\n`);
  } catch (error) {
    io.stderr(`warning: cannot write the job summary: ${(error as Error).message}`);
  }
}

/** Issues listed in a job summary; the rest are counted. Summaries are limited to 1 MiB. */
const SUMMARY_ISSUE_LIMIT = 50;

/** A Markdown table of issues for a job summary. */
export function issueTable(
  issues: readonly ValidationIssue[],
  pathOf: (issue: ValidationIssue) => string,
): string {
  if (issues.length === 0) return '';
  const rows = issues.slice(0, SUMMARY_ISSUE_LIMIT).map((issue) => {
    const location = issue.line === undefined ? pathOf(issue) : `${pathOf(issue)}:${issue.line}`;
    const icon = { error: '❌', warning: '⚠️', info: 'ℹ️' }[issue.severity];
    return `| ${icon} ${issue.severity} | \`${cell(location)}\` | \`${cell(issue.rule)}\` | ${cell(issue.message)} |`;
  });
  const more =
    issues.length > SUMMARY_ISSUE_LIMIT
      ? `\n\n…and ${issues.length - SUMMARY_ISSUE_LIMIT} more. Run \`archtrail validate\` to see them all.`
      : '';
  return `| Severity | File | Rule | Message |\n| --- | --- | --- | --- |\n${rows.join('\n')}${more}`;
}

/** Escapes text for a Markdown table cell. */
function cell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replaceAll('|', '\\|').replaceAll('`', "'");
}

/** Escaping rules of the Actions toolkit (`@actions/core`, `command.ts`). */
function escapeData(value: string): string {
  return value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

function escapeProperty(value: string): string {
  return escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
}
