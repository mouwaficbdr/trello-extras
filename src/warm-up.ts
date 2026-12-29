import {
  createMcpHandler,
  isInitializeRequest,
  type JSONRPCMessage,
  type McpServer,
  type Transport,
} from '@modelcontextprotocol/server';
import * as z from 'zod';

const INITIALIZE = {
  method: 'initialize',
  params: {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'warm-up', version: '1' },
  },
};

/**
 * Makes a server answer its first messages in memory.
 *
 * Called while a Worker starts, this moves one-time work (compiling functions,
 * building and converting schemas) out of the first request, whose CPU time is
 * limited. Workers allow no I/O, timer or random value at that point.
 *
 * Give it a server made for this: it adds a tool to call, so that no real one runs.
 */
export async function warmUp(server: McpServer): Promise<void> {
  let settle: (message: JSONRPCMessage) => void = () => {};
  server.registerTool(
    'warm-up',
    { inputSchema: z.object({ items: z.array(z.string()) }) },
    ({ items }) => ({ content: [{ type: 'text', text: items.join() }] }),
  );
  const transport: Transport = {
    start: async () => {},
    close: async () => {},
    send: async (message) => settle(message),
  };
  await server.connect(transport);

  let id = 0;
  const ask = async (method: string, params: Record<string, unknown>) => {
    const answer = await new Promise<JSONRPCMessage>((resolve) => {
      settle = resolve;
      transport.onmessage?.({ jsonrpc: '2.0', id: ++id, method, params });
    });
    if ('error' in answer) throw new Error(`${method}: ${answer.error.message}`);
  };

  await ask(INITIALIZE.method, INITIALIZE.params);
  await ask('tools/list', {});
  await ask('tools/call', { name: 'warm-up', arguments: { items: ['item'] } });
}

/**
 * Does the same for the HTTP side, which the messages above do not go through.
 *
 * Workers refuse a request or a response with a body while they start. So this
 * sends a notification, whose answer is empty, and hands over its body parsed.
 */
export async function warmUpHttp(newServer: () => McpServer): Promise<void> {
  const request = new Request('https://warm-up.invalid/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
  });
  const { status } = await createMcpHandler(newServer).fetch(request, {
    parsedBody: { jsonrpc: '2.0', method: 'notifications/initialized' },
  });
  if (status !== 202) throw new Error(`notifications/initialized: HTTP ${status}`);

  // The handler checks every message with this, and only a full one reaches all of its schema.
  isInitializeRequest({ jsonrpc: '2.0', id: 1, ...INITIALIZE });
}
