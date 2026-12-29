import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

export interface TrelloRequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
}

export interface TrelloApi {
  request<T>(method: string, path: string, options?: TrelloRequestOptions): Promise<T>;
}

export interface ToolOptions {
  trello: TrelloApi;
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
