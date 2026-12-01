import { describe, expect, it } from 'vitest';
import { compileIgnore } from '../src/index.js';

const matches = (pattern: string, path: string) => compileIgnore([pattern])(path);

describe('compileIgnore', () => {
  it('matches names at any depth when the pattern has no slash', () => {
    expect(matches('drafts', 'drafts')).toBe(true);
    expect(matches('drafts', 'payments/drafts')).toBe(true);
    expect(matches('*.wip.puml', 'a/b/flow.wip.puml')).toBe(true);
    expect(matches('*.wip.puml', 'a/flow.puml')).toBe(false);
    expect(matches('flow?.mmd', 'flow2.mmd')).toBe(true);
  });

  it('anchors patterns with a slash to the root', () => {
    expect(matches('legacy/old.puml', 'legacy/old.puml')).toBe(true);
    expect(matches('legacy/old.puml', 'x/legacy/old.puml')).toBe(false);
    expect(matches('/legacy', 'legacy')).toBe(true);
    expect(matches('payments/*', 'payments/a/b.mmd')).toBe(false);
  });

  it('matches any number of segments with **', () => {
    expect(matches('**/old.puml', 'old.puml')).toBe(true);
    expect(matches('**/old.puml', 'a/b/old.puml')).toBe(true);
    expect(matches('legacy/**', 'legacy/a/b.puml')).toBe(true);
    expect(matches('a/**/z.mmd', 'a/z.mmd')).toBe(true);
    expect(matches('a/**/z.mmd', 'a/b/c/z.mmd')).toBe(true);
  });

  it('treats other characters literally', () => {
    expect(matches('v1.0', 'v1.0')).toBe(true);
    expect(matches('v1.0', 'v100')).toBe(false);
    expect(matches('(old)', '(old)')).toBe(true);
  });

  it('matches nothing without patterns and rejects empty ones', () => {
    expect(compileIgnore([])('anything')).toBe(false);
    expect(() => compileIgnore([' / '])).toThrow('Empty ignore pattern');
  });
});
