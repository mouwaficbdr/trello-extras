import { McpServer } from '@modelcontextprotocol/server';
import { afterEach, expect, test, vi } from 'vitest';
import * as z from 'zod';
import { loadOptions } from '../../src/config.js';
import { createServer } from '../../src/server.js';
import { warmUp } from '../../src/warm-up.js';

afterEach(() => vi.unstubAllGlobals());

test('lists the tools of the server without calling them', async () => {
  const schema = z.object({});
  const convert = vi.fn(schema['~standard'].jsonSchema.input);
  const handler = vi.fn(() => ({ content: [] }));
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  const { validate, vendor, jsonSchema } = schema['~standard'];
  server.registerTool(
    'example',
    {
      inputSchema: {
        '~standard': {
          version: 1,
          vendor,
          validate,
          jsonSchema: { ...jsonSchema, input: convert },
        },
      },
    },
    handler,
  );

  await warmUp(server);

  expect(convert).toHaveBeenCalled();
  expect(handler).not.toHaveBeenCalled();
});

test('uses nothing that Workers refuse at startup', async () => {
  const refused = vi.fn(() => {
    throw new Error('refused at startup');
  });
  const server = createServer(loadOptions({ TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' }));
  for (const name of ['fetch', 'setTimeout', 'setInterval', 'Response']) {
    vi.stubGlobal(name, refused);
  }
  vi.stubGlobal('crypto', { randomUUID: refused, getRandomValues: refused });

  await warmUp(server);

  expect(refused).not.toHaveBeenCalled();
});

test('fails when the tools cannot be listed', async () => {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  server.registerTool('example', { inputSchema: z.object({ date: z.date() }) }, () => ({
    content: [],
  }));

  await expect(warmUp(server)).rejects.toThrow('tools/list');
});
