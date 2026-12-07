import { describe, expect, it } from 'vitest';
import { agentsOf } from '../src/index.js';

const commit = (author: string, email: string, message = 'Change') => ({ author, email, message });

describe('agentsOf', () => {
  it('recognizes agents as authors', () => {
    expect(agentsOf(commit('Claude', 'noreply@anthropic.com'))).toEqual(['Claude']);
    expect(agentsOf(commit('Copilot', '198982749+Copilot@users.noreply.github.com'))).toEqual([
      'GitHub Copilot',
    ]);
    expect(agentsOf(commit('Cursor Agent', 'cursoragent@cursor.com'))).toEqual(['Cursor']);
    expect(
      agentsOf(commit('devin-ai-integration[bot]', '1+devin@users.noreply.github.com')),
    ).toEqual(['Devin']);
    expect(agentsOf(commit('Ada (aider)', 'ada@example.com'))).toEqual(['Aider']);
  });

  it('recognizes agents in Co-authored-by trailers, once each', () => {
    const message =
      'Add the orders database\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nco-authored-by: Claude <noreply@anthropic.com>';
    expect(agentsOf(commit('Ada', 'ada@example.com', message))).toEqual(['Claude']);
  });

  it('leaves people alone, and takes extra agents from the config', () => {
    expect(agentsOf(commit('Claudia Schmidt', 'claudia@example.com'))).toEqual([]);
    expect(
      agentsOf(commit('Ada', 'ada@example.com', 'Fix\n\nCo-authored-by: Bob <bob@example.com>')),
    ).toEqual([]);
    expect(agentsOf(commit('archbot', 'archbot@acme.internal'), ['ArchBot', ''])).toEqual([
      'ArchBot',
    ]);
  });
});
