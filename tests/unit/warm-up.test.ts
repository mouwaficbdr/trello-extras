import { McpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as z from 'zod';
import { loadOptions } from '../../src/config.js';
import { createServer } from '../../src/server.js';
import { warmUp, warmUpHttp } from '../../src/warm-up.js';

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

describe('over HTTP', () => {
  const newServer = () => new McpServer({ name: 'test', version: '0.0.0' });

  test('makes a server receive a message', async () => {
    const factory = vi.fn(newServer);

    await warmUpHttp(factory);

    expect(factory).toHaveBeenCalledOnce();
    expect(factory.mock.results[0]?.value.isConnected()).toBe(false);
  });

  test('uses nothing that Workers refuse at startup', async () => {
    const refused = vi.fn(() => {
      throw new Error('refused at startup');
    });
    // Workers only refuse the requests and responses that have a body.
    class EmptyResponse extends Response {
      constructor(body: ConstructorParameters<typeof Response>[0], init?: ResponseInit) {
        if (body != null) refused();
        super(body, init);
      }
    }
    class EmptyRequest extends Request {
      constructor(input: string, init?: RequestInit) {
        if (init?.body != null) refused();
        super(input, init);
      }
    }
    for (const name of ['fetch', 'setTimeout', 'setInterval']) vi.stubGlobal(name, refused);
    vi.stubGlobal('Response', EmptyResponse);
    vi.stubGlobal('Request', EmptyRequest);
    vi.stubGlobal('crypto', { randomUUID: refused, getRandomValues: refused });

    await warmUpHttp(newServer);

    expect(refused).not.toHaveBeenCalled();
  });

  test('fails when no server can be made', async () => {
    const factory = () => {
      throw new Error('no server');
    };

    await expect(warmUpHttp(factory)).rejects.toThrow('HTTP 500');
  });
});
