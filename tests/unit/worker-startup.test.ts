import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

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

describe('the rest of the path of a request', () => {
  test('is prepared too, without sending anything', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const actual =
      await vi.importActual<typeof import('../../src/warm-up.js')>('../../src/warm-up.js');
    const warmUpHttp = vi.fn(actual.warmUpHttp);
    vi.doMock('../../src/warm-up.js', () => ({ ...actual, warmUpHttp }));
    const digest = vi.spyOn(crypto.subtle, 'digest');
    const { TrelloClient } = await import('../../src/trello/client.js');
    const request = vi.spyOn(TrelloClient.prototype, 'request');

    await start();

    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    await expect(request.mock.results[0]?.value).rejects.toThrow('Not sent');
    expect(warmUpHttp).toHaveBeenCalled();
    expect(digest).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  test('logs any other failure than the expected refusal', async () => {
    const { TrelloClient } = await import('../../src/trello/client.js');
    vi.spyOn(TrelloClient.prototype, 'request').mockRejectedValue(new Error('broken'));

    await start();

    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(expect.stringContaining('broken')));
  });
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
