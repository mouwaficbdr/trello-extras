import type { JSONRPCMessage, McpServer, Transport } from '@modelcontextprotocol/server';
import * as z from 'zod';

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

  await ask('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'warm-up', version: '1' },
  });
  await ask('tools/list', {});
  await ask('tools/call', { name: 'warm-up', arguments: { items: ['item'] } });
}
