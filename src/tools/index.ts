import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod'; // `{ z }` would add every zod locale to the Worker bundle
import type { TrelloClient } from '../trello/client.js';

export interface ToolOptions {
  trello: TrelloClient;
  allowDeletes: boolean;
}

// A new server is built for every HTTP request: keep schemas at module level so
// they are created once per isolate.
const pingInput = z.object({});

export function registerTools(server: McpServer, _options: ToolOptions): void {
  server.registerTool(
    'ping',
    {
      description: 'Check that the server is reachable.',
      inputSchema: pingInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => ({ content: [{ type: 'text', text: 'pong' }] }),
  );
}
