import { describe, expect, it } from 'vitest';
import { validateConfig } from '../src/index.js';

describe('tickets in the config file', () => {
  const read = (tickets: unknown) => () =>
    validateConfig({ tickets }, '/repo/archtrail.config.yml');

  it('reads the URL template and project keys', () => {
    expect(
      validateConfig(
        { tickets: { url: 'https://acme.atlassian.net/browse/{key}', projects: ['pay', 'OPS'] } },
        '/repo/archtrail.config.yml',
      ).tickets,
    ).toEqual({ url: 'https://acme.atlassian.net/browse/{key}', projects: ['PAY', 'OPS'] });
  });

  it('rejects a URL without {key}, other schemes and bad project keys', () => {
    expect(read({ url: 'https://acme.atlassian.net/browse/' })).toThrow('{key}');
    expect(read({ url: 'javascript:alert({key})' })).toThrow('http(s) URL');
    expect(read({ url: 'https://x/{key}', projects: ['P-1'] })).toThrow('project keys');
    expect(read({ url: 'https://x/{key}', token: 'x' })).toThrow('unknown key "tickets.token"');
  });
});

describe('strict in the config file', () => {
  const file = '/repo/archtrail.config.yml';
  it('reads rules, with one pattern or a list', () => {
    expect(
      validateConfig(
        { strict: [{ code: 'services/pay', diagrams: ['pay/**'] }, { code: ['a', 'b'] }] },
        file,
      ).strict,
    ).toEqual([{ code: ['services/pay'], diagrams: ['pay/**'] }, { code: ['a', 'b'] }]);
  });
  it('rejects bad rules', () => {
    expect(() => validateConfig({ strict: { code: 'x' } }, file)).toThrow(
      'list of { code, diagrams }',
    );
    expect(() => validateConfig({ strict: [{ diagrams: 'x' }] }, file)).toThrow('strict[0].code');
    expect(() => validateConfig({ strict: [{ code: 'x', path: 'y' }] }, file)).toThrow(
      'unknown key',
    );
  });
});
