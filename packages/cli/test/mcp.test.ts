import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHubIndex } from '@archtrail/hub';
import { buildHubSite } from '@archtrail/viewer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main } from '../src/index.js';
import { mcpCommand } from '../src/mcp.js';
import { handleMessage, type McpTool, ToolError } from '../src/mcp-protocol.js';

let cwd: string;
let err: string[];

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};
const io = (): CliIo => ({ stdout: () => {}, stderr: (t) => err.push(t), env: {}, cwd });
const write = async (path: string, content: string) => {
  await mkdir(join(cwd, path, '..'), { recursive: true });
  await writeFile(join(cwd, path), content);
};

/** Sends requests to `archtrail mcp` and returns the responses by id. */
// biome-ignore lint/suspicious/noExplicitAny: JSON-RPC responses of any shape, read field by field
async function ask(args: string[], requests: object[]): Promise<Map<unknown, Record<string, any>>> {
  const lines: string[] = [];
  async function* input() {
    // Split mid-message on purpose: the server must buffer partial lines.
    const text = requests.map((r) => JSON.stringify(r)).join('\n');
    yield text.slice(0, 7);
    yield `${text.slice(7)}\n`;
  }
  const code = await mcpCommand(args, io(), '0.5.0', {
    input: input(),
    write: (l) => lines.push(l),
  });
  expect(code).toBe(0);
  return new Map(lines.map((l) => JSON.parse(l)).map((m) => [m.id, m]));
}

const call = (id: number, name: string, args: object = {}) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name, arguments: args },
});
// biome-ignore lint/suspicious/noExplicitAny: JSON-RPC responses of any shape, read field by field
const data = (response: Record<string, any> | undefined) =>
  JSON.parse(response?.result.content[0].text);

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-mcp-'));
  err = [];
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe('MCP protocol', () => {
  const tools: McpTool[] = [
    {
      name: 'echo',
      title: 'Echo',
      description: 'Says it back',
      inputSchema: { type: 'object', properties: {} },
      run: async (args) => {
        if (args.fail === 'usage') throw new ToolError('Pass something else.');
        if (args.fail === 'crash') throw new Error('boom');
        return { said: args.text };
      },
    },
  ];
  const info = { name: 'archtrail', version: '1', instructions: 'Hi' };
  const send = (message: unknown) =>
    handleMessage(
      typeof message === 'string' ? message : JSON.stringify(message),
      tools,
      info,
      // biome-ignore lint/suspicious/noExplicitAny: JSON-RPC responses of any shape, read field by field
    ) as Promise<any>;

  it('negotiates the protocol version', async () => {
    const known = await send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    expect(known.result).toMatchObject({
      protocolVersion: '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'archtrail', version: '1' },
      instructions: 'Hi',
    });
    const future = await send({
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '2099-01-01' },
    });
    expect(future.result.protocolVersion).toBe('2025-11-25');
  });

  it('lists and calls tools, read-only', async () => {
    const list = await send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(list.result.tools[0]).toMatchObject({
      name: 'echo',
      annotations: { readOnlyHint: true },
    });
    expect(list.result.tools[0].run).toBeUndefined();
    const called = await send({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'echo', arguments: { text: 'hi' } },
    });
    expect(called.result.structuredContent).toEqual({ said: 'hi' });
    expect(JSON.parse(called.result.content[0].text)).toEqual({ said: 'hi' });
  });

  it('returns tool problems as results and protocol problems as errors', async () => {
    const usage = await send(call(1, 'echo', { fail: 'usage' }));
    expect(usage.result).toEqual({
      content: [{ type: 'text', text: 'Pass something else.' }],
      isError: true,
    });
    const crash = await send(call(2, 'echo', { fail: 'crash' }));
    expect(crash.result.content[0].text).toBe('archtrail could not answer: boom');
    expect((await send(call(3, 'nope'))).error.code).toBe(-32602);
    expect((await send({ jsonrpc: '2.0', id: 4, method: 'resources/list' })).error.code).toBe(
      -32601,
    );
    expect((await send('{nope')).error.code).toBe(-32700);
    expect((await send({ id: 5 })).error.code).toBe(-32600);
    expect(await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeUndefined();
    expect(await send({ jsonrpc: '2.0', id: 6, result: {} })).toBeUndefined();
    expect((await send({ jsonrpc: '2.0', id: 7, method: 'ping' })).result).toEqual({});
  });
});

describe('archtrail mcp on one repository', { timeout: 30_000 }, () => {
  beforeEach(async () => {
    execFileSync('git', ['init', '-q'], { cwd, env: GIT_ENV });
    await write('archtrail.config.yml', 'source: docs/arch\ntitle: Shop\n');
    await write(
      'docs/arch/architecture.yml',
      'owner: shop-team\nsystem:\n  name: Shop\n  dependsOn: [Ledger]\n',
    );
    await write(
      'docs/arch/context.mmd',
      'flowchart LR\n  web[Web App] -->|places orders| api[Orders API]\n  api --> db[(Orders DB)]\n',
    );
    await write(
      'docs/arch/sequence.mmd',
      'sequenceDiagram\n  participant Web App\n  participant Orders Api\n',
    );
    await write(
      'docs/adr/0001-use-postgres.md',
      '# 1. Use Postgres for the Orders DB\n\nStatus: accepted\n',
    );
  });

  it('answers about systems, elements, decisions and search', async () => {
    const responses = await ask(
      [],
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        call(2, 'list_systems'),
        call(3, 'get_element', { name: 'orders db' }),
        call(4, 'get_system', { system: 'shop' }),
        call(5, 'search', { query: 'orders', kind: 'element' }),
        call(6, 'list_decisions', { element: 'Orders DB' }),
        call(7, 'get_element', { name: 'Ordrs' }),
        call(8, 'get_system', { system: 'Nope' }),
        call(9, 'search', { query: '' }),
        call(10, 'search', { query: 'x', kind: 'planet' }),
      ],
    );
    expect(responses.get(1)?.result.instructions).toContain('update the diagrams');
    expect(data(responses.get(2))).toMatchObject({
      title: 'Shop',
      systems: [{ name: 'Shop', owner: 'shop-team', diagrams: 2, dependsOn: [], usedBy: [] }],
    });
    expect(data(responses.get(3))).toEqual({
      matches: [
        {
          name: 'Orders DB',
          kind: 'database',
          owners: ['shop-team'],
          drawnIn: [{ diagram: 'context', file: 'docs/arch/context.mmd', line: 3 }],
          uses: [],
          usedBy: [{ element: 'Orders API', file: 'docs/arch/context.mmd', line: 3 }],
          decisions: [{ title: 'Use Postgres for the Orders DB', status: 'accepted' }],
        },
      ],
    });
    const system = data(responses.get(4));
    expect(system).toMatchObject({
      name: 'Shop',
      owners: ['shop-team'],
      dependsOnOutsideHub: ['Ledger'],
    });
    expect(system.diagrams.map((d: { file: string }) => d.file)).toEqual([
      'docs/arch/context.mmd',
      'docs/arch/sequence.mmd',
    ]);
    expect(system.decisions).toEqual([
      {
        number: 1,
        title: 'Use Postgres for the Orders DB',
        status: 'accepted',
        file: 'docs/adr/0001-use-postgres.md',
      },
    ]);
    // "Orders Api" in the sequence is the same element as "Orders API": one key.
    expect(data(responses.get(5)).results.map((r: { name: string }) => r.name)).toEqual([
      'Orders API',
      'Orders DB',
    ]);
    expect(data(responses.get(6)).decisions).toHaveLength(1);
    expect(responses.get(7)?.result.isError).toBe(true);
    expect(responses.get(8)?.result.content[0].text).toBe('No system "Nope". Systems: Shop.');
    expect(responses.get(9)?.result.content[0].text).toBe('"query" must be a non-empty string.');
    expect(responses.get(10)?.result.isError).toBe(true);
    expect(err[0]).toMatch(/^archtrail mcp: 2 diagrams in /);
  });

  it('checks edited diagrams and says what they link up with', async () => {
    const first = await ask([], [call(1, 'check_diagrams', { paths: ['docs/arch/sequence.mmd'] })]);
    const result = data(first.get(1));
    // "Orders Api" in the sequence looks like a typo of "Orders API".
    expect(result.valid).toBe(true);
    expect(result.links).toEqual([
      {
        file: 'docs/arch/sequence.mmd',
        elements: [
          { name: 'Web App', alsoIn: ['context'] },
          { name: 'Orders API', alsoIn: ['context'] },
        ],
      },
    ]);

    // The agent edits a diagram; the next call sees it.
    await write('docs/arch/context.mmd', '@startuml\nA -> B\n');
    const second = await ask(
      [],
      [
        call(1, 'check_diagrams', { paths: ['context.mmd'] }),
        call(2, 'check_diagrams', { paths: ['nope.mmd'] }),
        call(3, 'check_diagrams', { paths: 'x' }),
      ],
    );
    expect(data(second.get(1)).links[0].file).toBe('docs/arch/context.mmd');
    expect(second.get(2)?.result.content[0].text).toMatch(/^None of nope.mmd is a diagram file/);
    expect(second.get(3)?.result.content[0].text).toBe('"paths" must be a list of file paths.');
    const all = data((await ask([], [call(1, 'check_diagrams')])).get(1));
    expect(all.diagramsChecked).toBe(2);
    expect(all.links).toBeUndefined();
  });
});

describe('archtrail mcp --hub', { timeout: 30_000 }, () => {
  it('answers for every system of a built hub', async () => {
    const manifest = (name: string, extra: object = {}) => ({
      $schema: 'x',
      schemaVersion: 1 as const,
      generator: { name: 'archtrail' as const, version: '0.5.0' },
      generatedAt: '2026-12-07T10:00:00.000Z',
      title: name,
      repository: {
        url: `https://github.com/acme/${name.toLowerCase()}`,
        commit: 'abc1234',
        directory: 'docs',
      },
      system: { name, key: name.toLowerCase() },
      diagrams: [
        {
          id: 'c',
          title: 'Context',
          format: 'mermaid' as const,
          path: 'c.mmd',
          category: 'general',
          page: 'd/c.html',
        },
      ],
      ...extra,
    });
    const index = buildHubIndex(
      [
        {
          source: 'acme/orders',
          manifest: manifest('Orders', {
            elements: [
              { key: 'api', label: 'API', kind: 'container', diagrams: [{ id: 'c', line: 2 }] },
              {
                key: 'payments',
                label: 'Payments',
                kind: 'system',
                diagrams: [{ id: 'c', line: 3 }],
              },
            ],
            relations: [
              { from: 'api', to: 'payments', diagrams: [{ id: 'c', line: 4, label: 'charges' }] },
            ],
          }),
        },
        {
          source: 'acme/payments',
          manifest: manifest('Payments'),
          site: 'https://acme.github.io/payments/',
        },
      ],
      { title: 'Acme' },
    );
    await buildHubSite({ index, outDir: join(cwd, '_hub') });

    const responses = await ask(
      ['--hub', '_hub'],
      [
        call(1, 'get_system', { system: 'Payments' }),
        call(2, 'get_element', { name: 'payments', system: 'orders' }),
        call(3, 'check_diagrams'),
        call(4, 'search', { query: 'context' }),
      ],
    );
    expect(data(responses.get(1)).usedBy).toEqual([
      {
        system: 'Orders',
        evidence: [
          {
            drawnIn: 'Orders',
            file: 'docs/c.mmd',
            line: 4,
            link: 'https://github.com/acme/orders/blob/abc1234/docs/c.mmd',
            from: 'api',
            to: 'payments',
            label: 'charges',
          },
        ],
      },
    ]);
    expect(data(responses.get(2)).matches[0]).toMatchObject({ name: 'Payments', system: 'Orders' });
    expect(responses.get(3)?.result.content[0].text).toBe(
      'check_diagrams works on one repository, not on a hub.',
    );
    expect(
      data(responses.get(4)).results.map((r: { system: string; link?: string }) => [
        r.system,
        r.link,
      ]),
    ).toEqual([
      ['Orders', 'https://github.com/acme/orders/blob/abc1234/docs/c.mmd'],
      ['Payments', 'https://acme.github.io/payments/d/c.html'],
    ]);

    // Its hub.json names the same hub.
    const again = await ask(
      ['--hub', '_hub/hub.json'],
      [call(1, 'get_system', { system: 'Payments' })],
    );
    expect(data(again.get(1)).usedBy).toHaveLength(1);
  });

  it('explains what it needs', async () => {
    expect(await main(['mcp', '--hub', 'nowhere'], io())).toBe(2);
    expect(err.at(-1)).toContain('Not a built hub: cannot read hub.json in nowhere');
    expect(await main(['mcp', 'docs', '--hub', 'x'], io())).toBe(2);
  });
});
