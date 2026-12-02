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
