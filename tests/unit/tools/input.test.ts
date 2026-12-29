import type { JSONRPCMessage, Transport } from '@modelcontextprotocol/server';
import { expect, test } from 'vitest';
import * as z from 'zod';
import { loadOptions } from '../../../src/config.js';
import { createServer } from '../../../src/server.js';
import { toolInput } from '../../../src/tools/input.js';

test('validates like the schema it wraps', async () => {
  const input = toolInput(z.object({ limit: z.number().default(20) }));

  expect(await input['~standard'].validate({})).toEqual({ value: { limit: 20 } });
  expect(await input['~standard'].validate({ limit: 'x' })).toHaveProperty('issues');
});

test('describes the same input as the schema it wraps', () => {
  const schema = z.object({ card: z.string().describe('A card') });
  const target = { target: 'draft-2020-12' } as const;

  expect(toolInput(schema)['~standard'].jsonSchema.input(target)).toEqual(
    schema['~standard'].jsonSchema.input(target),
  );
});

/** What a new server lists, before the client side copies it. */
async function listTools(): Promise<{ name: string; inputSchema: { properties?: object } }[]> {
  const server = createServer(loadOptions({ TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' }));
  return new Promise((resolve, reject) => {
    const transport: Transport = {
      start: async () => {},
      close: async () => {},
      send: async (message: JSONRPCMessage) => {
        if ('result' in message) resolve(message.result.tools as never);
      },
    };
    server
      .connect(transport)
      .then(() => transport.onmessage?.({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
      .catch(reject);
  });
}

test('is used by every tool, so that a new server does not convert the schemas again', async () => {
  const [first, second] = [await listTools(), await listTools()];

  expect(first.length).toBeGreaterThan(0);
  for (const [index, tool] of first.entries()) {
    expect(second[index]?.inputSchema.properties, tool.name).toBe(tool.inputSchema.properties);
  }
});
