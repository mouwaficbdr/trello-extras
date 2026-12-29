import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, beforeEach, expect, test } from 'vitest';

const entry = fileURLToPath(new URL('../../dist/stdio.js', import.meta.url));

let client: Client;

beforeEach(async () => {
  client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry] }));
});

afterEach(() => client.close());

test('serves tools over stdio', async () => {
  const result = await client.callTool({ name: 'ping', arguments: {} });

  expect(result.content).toEqual([{ type: 'text', text: 'pong' }]);
});
