import { type DiagramSource, validateDiagrams } from '@archtrail/core';

/** A problem in a diagram file, for the Problems panel. */
export interface Problem {
  /** Line, counting from 0, as editors do. */
  line: number;
  severity: 'error' | 'warning' | 'info';
  rule: string;
  message: string;
}

/**
 * What `archtrail validate` says about the diagrams of one file, without rendering them:
 * statements left out of the model, unreadable files, unbalanced markers, names that look
 * like typos of each other within the file.
 */
export function problemsOf(diagrams: readonly DiagramSource[]): Problem[] {
  return validateDiagrams(diagrams)
    .filter((issue) => issue.rule !== 'duplicate-title')
    .map((issue) => ({
      line: Math.max(0, (issue.line ?? 1) - 1),
      severity: issue.severity,
      rule: issue.rule,
      message: issue.message,
    }));
}
