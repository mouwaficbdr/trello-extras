import { createMcpHandler } from '@modelcontextprotocol/server';
import { type Env, loadOptions } from './config.js';
import { createServer } from './server.js';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== '/mcp') {
      return new Response('Not found', { status: 404 });
    }
    const options = loadOptions(env);
    return createMcpHandler(() => createServer(options)).fetch(request);
  },
};
