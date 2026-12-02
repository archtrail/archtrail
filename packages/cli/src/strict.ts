import { changedFiles, compileIgnore, type DiagramDiff } from '@archtrail/core';
import type { StrictRule } from './config.js';

/** Code that changed while none of its diagrams did. */
export interface StrictViolation {
  /** Changed files the rule covers, from the repository root. */
  files: string[];
  /** The rule's diagram patterns; empty for "any diagram". */
  diagrams: string[];
}

/**
 * Checks the `strict` rules of the config file against a diff: every rule whose code
 * changed needs a changed diagram that matches it. Layout-only changes to a diagram
 * count: someone looked at it.
 */
export async function checkStrict(
  rules: readonly StrictRule[],
  diagrams: readonly Pick<DiagramDiff, 'path'>[],
  range: { dir: string; base: string; head?: string | undefined },
): Promise<StrictViolation[]> {
  if (rules.length === 0) return [];
  const files = await changedFiles(range.dir, range.base, range.head);
  const violations: StrictViolation[] = [];
  for (const rule of rules) {
    const code = matcher(rule.code);
    const touched = files.filter(code);
    if (touched.length === 0) continue;
    const wanted = rule.diagrams ? matcher(rule.diagrams) : () => true;
    if (diagrams.some((diagram) => wanted(diagram.path))) continue;
    violations.push({ files: touched, diagrams: rule.diagrams ?? [] });
  }
  return violations;
}

/** A path matches when it, or a directory it is in, matches a pattern, as in gitignore. */
function matcher(patterns: readonly string[]): (path: string) => boolean {
  const match = compileIgnore(patterns);
  return (path) => {
    const parts = path.split('/');
    return parts.some((_, i) => match(parts.slice(0, i + 1).join('/')));
  };
}
