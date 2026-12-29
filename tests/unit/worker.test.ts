import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import worker from '../../src/worker.js';

const KEY = 'abcdefghijklmnopqrstuvwxyz012345';
const env = { MCP_ACCESS_KEY: KEY, TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' };

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

function listTools(headers: Record<string, string>, url = 'https://worker.test/mcp') {
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
}

describe('access key', () => {
  test.each([
    ['Authorization', { authorization: `Bearer ${KEY}` }],
    ['Authorization with a lowercase scheme', { authorization: `bearer ${KEY}` }],
    ['x-api-key', { 'x-api-key': KEY }],
    ['x-api-key next to another scheme', { 'x-api-key': KEY, authorization: 'Basic abc' }],
  ])('is accepted in %s', async (_name, headers) => {
    const response = await worker.fetch(listTools(headers), env);

    expect(response.status).toBe(200);
  });

  test.each([
    ['no key', {}],
    ['an empty bearer key', { authorization: 'Bearer ' }],
    ['a wrong key', { authorization: `Bearer ${'x'.repeat(32)}` }],
    ['the start of the key', { authorization: `Bearer ${KEY.slice(0, -1)}` }],
    ['a longer key', { 'x-api-key': `${KEY}6` }],
    ['the key without its scheme', { authorization: KEY }],
  ])('answers 401 to %s', async (_name, headers) => {
    const response = await worker.fetch(listTools(headers), env);

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
    expect(await response.text()).not.toContain(KEY);
  });

  test('is never read from the URL', async () => {
    const url = `https://worker.test/mcp?key=${KEY}&access_token=${KEY}&x-api-key=${KEY}`;

    const response = await worker.fetch(listTools({}, url), env);

    expect(response.status).toBe(401);
  });
});

describe('configuration', () => {
  test.each([
    ['is missing', undefined],
    ['is empty', ''],
    ['is one character too short', 'k'.repeat(31)],
    ['is only long enough because of spaces', `${'k'.repeat(20)}${' '.repeat(20)}`],
  ])('refuses to serve when MCP_ACCESS_KEY %s', async (_name, key) => {
    const headers = { 'x-api-key': key?.trim() ?? '' };

    const response = await worker.fetch(listTools(headers), {
      ...env,
      MCP_ACCESS_KEY: key,
    });

    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('MCP_ACCESS_KEY');
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('MCP_ACCESS_KEY'));
  });

  test.each(['TRELLO_API_KEY', 'TRELLO_TOKEN'])(
    'refuses to serve without %s, and names it only in the logs',
    async (name) => {
      const response = await worker.fetch(listTools({ 'x-api-key': KEY }), {
        ...env,
        [name]: undefined,
      });

      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain('TRELLO');
      expect(logged).toHaveBeenCalledWith(expect.stringContaining(name));
    },
  );

  test('ignores the line break that shells leave around a secret', async () => {
    const response = await worker.fetch(listTools({ 'x-api-key': KEY }), {
      ...env,
      MCP_ACCESS_KEY: `${KEY}\n`,
    });

    expect(response.status).toBe(200);
  });

  test('never logs the rejected key', async () => {
    await worker.fetch(listTools({}), { ...env, MCP_ACCESS_KEY: 'too-short-secret' });

    expect(JSON.stringify(logged.mock.calls)).not.toContain('too-short-secret');
  });
});

describe('/health', () => {
  test.each([
    ['configured', env],
    ['not configured', {}],
  ])('gives the same answer when the server is %s', async (_name, environment) => {
    const response = await worker.fetch(new Request('https://worker.test/health'), environment);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});

test.each(['/', '/mcp/', '/mcp/extra', '/.well-known/oauth-protected-resource'])(
  'answers 404 on %s',
  async (path) => {
    const response = await worker.fetch(new Request(`https://worker.test${path}`), env);

    expect(response.status).toBe(404);
  },
);
