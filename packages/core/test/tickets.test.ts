import { describe, expect, it } from 'vitest';
import { findTicketKeys, isTicketKey, ticketUrl } from '../src/index.js';

describe('findTicketKeys', () => {
  const texts = [
    'PAY-123: refunds go through the ledger',
    'Fixes OPS-7 and PAY-123 (again); see ENG-42.\n\nUTF-8 everywhere, not pay-9 or X-1',
    'ABC-0 is not a key, nor is LONG-KEY-12 half of one',
  ];

  it('finds each key once, in order', () => {
    expect(findTicketKeys(texts)).toEqual(['PAY-123', 'OPS-7', 'ENG-42', 'UTF-8']);
  });

  it('keeps only the given projects', () => {
    expect(findTicketKeys(texts, { projects: ['pay', 'ENG'] })).toEqual(['PAY-123', 'ENG-42']);
  });
});

describe('ticketUrl', () => {
  it('fills in the key and its parts', () => {
    expect(ticketUrl('https://acme.atlassian.net/browse/{key}', 'PAY-123')).toBe(
      'https://acme.atlassian.net/browse/PAY-123',
    );
    expect(ticketUrl('https://tracker.example/{project}/issues/{number}', 'PAY-7')).toBe(
      'https://tracker.example/PAY/issues/7',
    );
  });

  it('checks keys', () => {
    expect(isTicketKey('PAY-1')).toBe(true);
    expect(isTicketKey('PAY-1)')).toBe(false);
    expect(isTicketKey('pay-1')).toBe(false);
  });
});
