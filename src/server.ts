import { McpServer } from '@modelcontextprotocol/server';
import { registerTools, type ToolOptions } from './tools/index.js';

export function createServer(options: ToolOptions): McpServer {
  const server = new McpServer({ name: 'trello-extras', version: '0.1.0' });
  registerTools(server, options);
  return server;
}
