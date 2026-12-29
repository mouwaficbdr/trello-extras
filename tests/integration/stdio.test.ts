import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, beforeEach, expect, test } from 'vitest';

const entry = fileURLToPath(new URL('../../dist/stdio.js', import.meta.url));

let client: Client;

beforeEach(async () => {
  client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: { TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' },
    }),
  );
});

afterEach(() => client.close());

test('serves tools over stdio', async () => {
  const result = await client.callTool({
    name: 'assign_members',
    arguments: { cards: ['not a card'], members: ['me'] },
  });

  // Refused before any request to Trello.
  expect(result.content).toEqual([
    { type: 'text', text: expect.stringContaining('"not a card" does not identify a card') },
  ]);
});

test('exits with the reason on stderr when a credential is missing', () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [entry], {
    env: { TRELLO_API_KEY: 'key' },
    encoding: 'utf8',
    timeout: 10_000,
  });

  expect(status).toBe(1);
  expect(stdout).toBe('');
  expect(stderr.trim().split('\n')).toEqual([expect.stringContaining('TRELLO_TOKEN')]);
});
