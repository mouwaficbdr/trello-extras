import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createTestHarness } from 'wrangler';

const KEY = 'an-access-key-that-is-long-enough';

const harness = createTestHarness(withKey(KEY));
let url: URL;

function withKey(key: string) {
  return {
    root: fileURLToPath(new URL('../..', import.meta.url)),
    workers: [
      {
        configPath: './wrangler.jsonc',
        prebuiltWorkerDir: './build/worker',
        secrets: { MCP_ACCESS_KEY: key, TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' },
      },
    ],
  };
}

async function connect(headers: Record<string, string>, mode: 'legacy' | 'auto' = 'auto') {
  const client = new Client({ name: 'test', version: '0.0.0' }, { versionNegotiation: { mode } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', url), { requestInit: { headers } }),
  );
  return client;
}

beforeAll(async () => {
  ({ url } = await harness.listen());
});

afterEach(() => {
  expect(JSON.stringify(harness.getLogs())).not.toContain(KEY);
});

afterAll(() => harness.close());

test('starts without a word in the logs', () => {
  expect(harness.getLogs()).toEqual([]);
});

describe.each([
  { era: 'legacy', mode: 'legacy' },
  { era: 'modern', mode: 'auto' },
] as const)('with a $era protocol client', ({ era, mode }) => {
  test.each([
    ['Authorization', { authorization: `Bearer ${KEY}` }],
    ['x-api-key', { 'x-api-key': KEY }],
  ])('serves tools to a client with the key in %s', async (_name, headers) => {
    const client = await connect(headers, mode);

    const { tools } = await client.listTools();
    const result = await client.callTool({
      name: 'assign_members',
      arguments: { cards: ['not a card'], members: ['me'] },
    });

    expect(client.getProtocolEra()).toBe(era);
    expect(tools.map((tool) => tool.name)).toContain('assign_members');
    // Refused before any request to Trello.
    expect(result.content).toEqual([
      { type: 'text', text: expect.stringContaining('"not a card" does not identify a card') },
    ]);
    await client.close();
  });

  test.each([
    ['no key', {}],
    ['a wrong key', { authorization: 'Bearer another-key-that-is-long-enough-too' }],
  ])('turns away a client with %s', async (_name, headers) => {
    await expect(connect(headers, mode)).rejects.toMatchObject({ status: 401 });
  });
});

test('refuses every client when its own key is too short', async () => {
  const short = 'too-short';
  await harness.update(withKey(short));
  ({ url } = await harness.listen());

  await expect(connect({ 'x-api-key': short })).rejects.toMatchObject({ status: 503 });

  expect(JSON.stringify(harness.getLogs())).toContain('MCP_ACCESS_KEY');
  expect(JSON.stringify(harness.getLogs())).not.toContain(short);
});
