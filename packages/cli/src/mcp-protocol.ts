/**
 * A Model Context Protocol server over stdio, as far as archtrail needs it: tools only.
 * Messages are JSON-RPC 2.0, one per line. Written by hand so the CLI and its single-file
 * binary carry no extra dependency; the protocol surface used here is small and stable.
 */

/** Protocol versions this server speaks, newest first. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  /** Returns data shown to the model as JSON. Throw {@link ToolError} for a usage problem. */
  run: (args: Record<string, unknown>) => Promise<unknown>;
}

/** A problem the model can fix by calling the tool differently: returned, not thrown. */
export class ToolError extends Error {
  override name = 'ToolError';
}

type JsonRpcId = string | number;
interface Request {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpServerInfo {
  name: string;
  version: string;
  /** Told to the client on initialization: what the server is for. */
  instructions: string;
}

/**
 * Handles one message and returns the response, or `undefined` for notifications and
 * responses, which get none.
 */
export async function handleMessage(
  line: string,
  tools: readonly McpTool[],
  info: McpServerInfo,
): Promise<object | undefined> {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return rpcError(null, -32700, 'Parse error: not JSON');
  }
  if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    // A response to something we never sent, or garbage: answer garbage that has an id.
    return isRecord(message) && 'id' in message && !('result' in message || 'error' in message)
      ? rpcError((message.id as JsonRpcId) ?? null, -32600, 'Invalid request')
      : undefined;
  }
  const request = message as unknown as Request;
  const isNotification = request.id === undefined;
  const id = request.id ?? null;
  const params = isRecord(request.params) ? request.params : {};

  switch (request.method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      const protocolVersion = (PROTOCOL_VERSIONS as readonly unknown[]).includes(asked)
        ? (asked as string)
        : PROTOCOL_VERSIONS[0];
      return result(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: info.name, version: info.version },
        instructions: info.instructions,
      });
    }
    case 'ping':
      return isNotification ? undefined : result(id, {});
    case 'tools/list':
      return result(id, {
        tools: tools.map(({ name, title, description, inputSchema }) => ({
          name,
          title,
          description,
          inputSchema,
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const tool = tools.find((t) => t.name === params.name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
      const args = isRecord(params.arguments) ? params.arguments : {};
      try {
        const data = await tool.run(args);
        return result(id, {
          content: [{ type: 'text', text: JSON.stringify(data, null, 1) }],
          ...(isRecord(data) && { structuredContent: data }),
        });
      } catch (error) {
        const text =
          error instanceof ToolError
            ? error.message
            : `archtrail could not answer: ${(error as Error).message}`;
        return result(id, { content: [{ type: 'text', text }], isError: true });
      }
    }
    default:
      if (isNotification) return undefined; // notifications/initialized, cancelled, …
      return rpcError(id, -32601, `Method not found: ${request.method}`);
  }
}

/** Runs the server on a stream of lines until it ends. Requests are answered in order. */
export async function serve(
  input: AsyncIterable<string | Buffer>,
  write: (line: string) => void,
  tools: readonly McpTool[],
  info: McpServerInfo,
): Promise<void> {
  let buffer = '';
  for await (const chunk of input) {
    buffer += chunk.toString();
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line !== '') {
        const response = await handleMessage(line, tools, info);
        if (response) write(JSON.stringify(response));
      }
      newline = buffer.indexOf('\n');
    }
  }
  if (buffer.trim() !== '') {
    const response = await handleMessage(buffer.trim(), tools, info);
    if (response) write(JSON.stringify(response));
  }
}

function result(id: JsonRpcId | null, value: object): object {
  return { jsonrpc: '2.0', id, result: value };
}

function rpcError(id: JsonRpcId | null, code: number, message: string): object {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
