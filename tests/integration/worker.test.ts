import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTestHarness } from 'wrangler';

const harness = createTestHarness({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  workers: [{ configPath: './wrangler.jsonc', prebuiltWorkerDir: './build/worker' }],
});
let url: URL;

beforeAll(async () => {
  ({ url } = await harness.listen());
});

afterAll(() => harness.close());

describe.each([
  { era: 'legacy', mode: 'legacy' },
  { era: 'modern', mode: 'auto' },
] as const)('with a $era protocol client', ({ era, mode }) => {
  test('serves tools on /mcp', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' }, { versionNegotiation: { mode } });
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', url)));

    const result = await client.callTool({ name: 'ping', arguments: {} });

    expect(client.getProtocolEra()).toBe(era);
    expect(result.content).toEqual([{ type: 'text', text: 'pong' }]);
    await client.close();
  });
});

test('answers 404 outside /mcp', async () => {
  const response = await harness.fetch('/');

  expect(response.status).toBe(404);
});
