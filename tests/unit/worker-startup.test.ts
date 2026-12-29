import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const env = { MCP_ACCESS_KEY: 'k'.repeat(32), TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' };

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetModules();
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.doUnmock('../../src/warm-up.js');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Loads the module as a new isolate does, and lets the warm-up finish. */
async function start() {
  const { default: worker } = await import('../../src/worker.js');
  await new Promise((resolve) => setImmediate(resolve));
  return worker;
}

function listTools() {
  return new Request('https://worker.test/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'x-api-key': env.MCP_ACCESS_KEY,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
}

test('warms up without a request or a secret', async () => {
  const fetch = vi.fn();
  const secretsRead: PropertyKey[] = [];
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('process', {
    ...process,
    env: new Proxy(process.env, {
      get(target, name) {
        if (name in env) secretsRead.push(name);
        return Reflect.get(target, name);
      },
    }),
  });

  await start();

  expect(logged).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(secretsRead).toEqual([]);
});

test.each([
  ['rejects', () => Promise.reject(new Error('broken'))],
  [
    'throws',
    () => {
      throw new Error('broken');
    },
  ],
])('still serves when the warm-up %s', async (_name, warmUp) => {
  vi.doMock('../../src/warm-up.js', () => ({ warmUp }));

  const worker = await start();
  const response = await worker.fetch(listTools(), env);

  expect(response.status).toBe(200);
  expect(await response.text()).toContain('"tools"');
  expect(logged).toHaveBeenCalledWith(expect.stringContaining('broken'));
});
