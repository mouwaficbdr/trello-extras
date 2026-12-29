import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TrelloClient } from '../../../src/trello/client.js';
import { TrelloError } from '../../../src/trello/errors.js';

const API_KEY = 'fake-api-key';
const TOKEN = 'fake-token';

type Reply = Response | Error | (() => Response | Promise<Response>);

/** Answers each request with the next reply, and records what was sent. */
function setup(replies: Reply[], options: { maxRequests?: number; allowDeletes?: boolean } = {}) {
  const sent: Request[] = [];
  const queue = [...replies];
  const client = new TrelloClient({
    apiKey: API_KEY,
    token: TOKEN,
    ...options,
    fetch: async (input, init) => {
      sent.push(new Request(input, init));
      const reply = queue.shift();
      if (reply === undefined) throw new Error('Unexpected request');
      if (reply instanceof Error) throw reply;
      return typeof reply === 'function' ? reply() : reply;
    },
  });
  return { client, sent };
}

function json(value: unknown, init?: ResponseInit): Response {
  return Response.json(value, init);
}

function tooMany(headers: Record<string, string> = {}): Response {
  return json(
    { error: 'API_TOKEN_LIMIT_EXCEEDED', message: 'Rate limit exceeded' },
    { status: 429, headers },
  );
}

async function failure(promise: Promise<unknown>): Promise<TrelloError> {
  const error = await promise.then(
    () => new Error('Expected a TrelloError, but the request succeeded'),
    (reason: unknown) => reason,
  );
  if (error instanceof TrelloError) return error;
  throw error;
}

describe('deleting', () => {
  it.each([
    '/boards/abc',
    '/BOARDS/abc',
    '/organizations/abc',
    '/%62oards/abc',
    '/lists/abc',
    '/members/abc',
    '/tokens/abc',
    '/boards/abc/labels/def',
  ])('never sends DELETE %s', async (path) => {
    const { client, sent } = setup([json({})], { allowDeletes: true });

    expect(await failure(client.request('DELETE', path))).toMatchObject({ kind: 'invalid_input' });
    expect(sent).toEqual([]);
  });

  it.each([
    '/cards/abc',
    '/cards/abc/attachments/def',
    '/cards/abc/checkItem/def',
    '/cards/abc/idMembers',
    '/cards/abc/idMembers/def/ghi',
    '/actions/abc',
    '/checklists/abc',
    '/labels/abc',
  ])('sends DELETE %s only when deletions are allowed', async (path) => {
    for (const options of [{}, { allowDeletes: false }]) {
      const { client, sent } = setup([json({})], options);
      const error = await failure(client.request('DELETE', path));
      expect(error).toMatchObject({ kind: 'invalid_input' });
      expect(error.message).toContain('ALLOW_DELETES');
      expect(sent).toEqual([]);
    }

    const { client, sent } = setup([json({})], { allowDeletes: true });
    await client.request('DELETE', path);
    expect(sent).toHaveLength(1);
  });

  it('always lets a member be taken off a card, which deletes nothing', async () => {
    const { client, sent } = setup([json({})]);

    await client.request('DELETE', '/cards/abc/idMembers/def');

    expect(sent).toHaveLength(1);
  });
});

describe('sending a request', () => {
  it('returns the parsed JSON', async () => {
    const { client } = setup([json({ id: 'abc', name: 'Card' })]);

    expect(await client.request('GET', '/cards/abc')).toEqual({
      id: 'abc',
      name: 'Card',
    });
  });

  it('returns undefined for an empty success', async () => {
    const { client } = setup([new Response('')]);

    expect(await client.request('POST', '/lists/abc/archiveAllCards')).toBeUndefined();
  });

  it('signs with the Authorization header and keeps credentials out of the URL', async () => {
    const { client, sent } = setup([json({})]);

    await client.request('GET', '/members/me', { query: { fields: 'id' } });

    expect(sent[0]?.headers.get('authorization')).toBe(
      `OAuth oauth_consumer_key="${API_KEY}", oauth_token="${TOKEN}"`,
    );
    expect(sent[0]?.url).toBe('https://api.trello.com/1/members/me?fields=id');
  });

  it('encodes the query and leaves out undefined values', async () => {
    const { client, sent } = setup([json({})]);

    await client.request('POST', '/cards', {
      query: { name: 'a&b=c é', pos: 1.5, closed: false, desc: undefined },
    });

    const url = new URL(sent[0]?.url ?? '');
    expect([...url.searchParams]).toEqual([
      ['name', 'a&b=c é'],
      ['pos', '1.5'],
      ['closed', 'false'],
    ]);
  });

  it('sends the body as JSON, keeping null', async () => {
    const { client, sent } = setup([json({})]);

    await client.request('PUT', '/cards/abc', { body: { due: null } });

    expect(sent[0]?.method).toBe('PUT');
    expect(sent[0]?.headers.get('content-type')).toBe('application/json');
    expect(await sent[0]?.json()).toEqual({ due: null });
  });

  it('uses the global fetch by default', async () => {
    const globalFetch = vi.fn(async () => json({ id: 'abc' }));
    vi.stubGlobal('fetch', globalFetch);
    try {
      const client = new TrelloClient({ apiKey: API_KEY, token: TOKEN });

      expect(await client.request('GET', '/members/me')).toEqual({ id: 'abc' });
      expect(globalFetch).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('calls fetch without a receiver, as Workers require', async () => {
    let receiver: unknown = 'not called';
    const client = new TrelloClient({
      apiKey: API_KEY,
      token: TOKEN,
      fetch: async function (this: unknown) {
        receiver = this;
        return json({});
      },
    });

    await client.request('GET', '/members/me');

    expect(receiver).toBeUndefined();
  });
});

describe('refusing an unsafe path', () => {
  it.each([
    '',
    'cards/abc',
    '//evil.example/x',
    '/cards//abc',
    '/cards/abc/',
    '/cards/../members/me',
    '/cards/./abc',
    '/cards/%2e%2e/members/me',
    '/cards/.%2E/members/me',
    '/cards/abc?fields=all',
    '/cards/abc#x',
    '/cards\\..\\members',
    '/cards/a b',
    '/cards/abc\n',
    '/cards/%',
    'https://evil.example/',
  ])('sends nothing for %j', async (path) => {
    const { client, sent } = setup([json({})]);

    expect((await failure(client.request('GET', path))).kind).toBe('invalid_input');
    expect(sent).toHaveLength(0);
  });

  it('accepts encoded segments', async () => {
    const { client, sent } = setup([json({})]);

    await client.request('GET', '/members/a%2Fb');

    expect(sent[0]?.url).toBe('https://api.trello.com/1/members/a%2Fb');
  });
});

describe('explaining a refusal', () => {
  it.each([
    [401, 'invalid token', 'unauthorized', 'TRELLO_TOKEN'],
    [401, 'expired token', 'unauthorized', 'TRELLO_TOKEN'],
    [401, 'invalid key', 'unauthorized', 'TRELLO_API_KEY'],
    [401, 'unauthorized card permission requested', 'forbidden', 'access'],
    [403, 'limit reached', 'forbidden', 'limit reached'],
    [404, 'The requested resource was not found.', 'not_found', 'deleted'],
    [400, 'invalid value for idMember', 'rejected', 'invalid value for idMember'],
    [409, 'conflict', 'rejected', 'conflict'],
    [500, '', 'unavailable', '500'],
    [503, '', 'unavailable', '503'],
  ])('turns %i %j into %s', async (status, body, kind, hint) => {
    const { client } = setup([new Response(body, { status })]);

    const error = await failure(client.request('GET', '/cards/abc'));

    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
    expect(error.message).toContain(hint);
  });

  it('reads the message of a JSON error', async () => {
    const { client } = setup([json({ message: 'member is already on the card' }, { status: 400 })]);

    const error = await failure(client.request('POST', '/cards/abc/idMembers'));

    expect(error.message).toContain('member is already on the card');
    expect(error.message).not.toContain('{');
  });

  it('leaves out an HTML error page and shortens a long message', async () => {
    const { client } = setup([
      new Response('<!DOCTYPE html><p>oops</p>', { status: 400 }),
      new Response('x'.repeat(5000), { status: 400 }),
    ]);

    const html = await failure(client.request('GET', '/cards/abc'));
    const long = await failure(client.request('GET', '/cards/abc'));

    expect(html.message).not.toContain('<');
    expect(long.message.length).toBeLessThan(400);
  });

  it('refuses to follow a redirect', async () => {
    const { client, sent } = setup([
      new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example/' },
      }),
    ]);

    const error = await failure(client.request('GET', '/cards/abc'));

    expect(error.kind).toBe('unavailable');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.redirect).toBe('manual');
  });

  it('reports a success that is not JSON', async () => {
    const { client } = setup([new Response('<html>')]);

    expect((await failure(client.request('GET', '/cards/abc'))).kind).toBe('unavailable');
  });
});

describe('a write whose outcome is unknown', () => {
  const unknownOutcomes: [string, () => Reply][] = [
    ['a server error', () => new Response('', { status: 500 })],
    ['a gateway timeout', () => new Response('', { status: 504 })],
    ['a request timeout', () => new Response('', { status: 408 })],
    ['a partial failure', () => new Response('', { status: 449 })],
    ['a lost connection', () => new TypeError('fetch failed')],
    ['an unreadable success', () => new Response('<html>')],
  ];

  it.each(unknownOutcomes)(
    'is sent once and asks to check first after %s',
    async (_name, reply) => {
      const { client, sent } = setup([reply()]);

      const error = await failure(client.request('POST', '/cards'));

      expect(error.kind).toBe('unavailable');
      expect(error.message).toContain('may have been applied');
      expect(error.message).toContain('Check');
      expect(sent).toHaveLength(1);
    },
  );

  it.each(unknownOutcomes)('does not alarm about a read after %s', async (_name, reply) => {
    const { client } = setup([reply()]);

    const error = await failure(client.request('GET', '/cards/abc'));

    expect(error.kind).toBe('unavailable');
    expect(error.message).not.toContain('applied');
  });

  it('covers a connection lost while reading the answer', async () => {
    const { client } = setup([
      () =>
        new Response(
          new ReadableStream({
            start: (controller) => controller.error(new TypeError('lost')),
          }),
        ),
    ]);

    const error = await failure(client.request('PUT', '/cards/abc'));

    expect(error.message).toContain('may have been applied');
  });

  it('does not cover a refusal whose explanation was lost', async () => {
    const { client } = setup([
      () =>
        new Response(
          new ReadableStream({
            start: (controller) => controller.error(new TypeError('lost')),
          }),
          { status: 400 },
        ),
    ]);

    const error = await failure(client.request('POST', '/cards'));

    expect(error.kind).toBe('rejected');
    expect(error.message).not.toContain('applied');
  });

  it('gives up on a request that never answers', async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const client = new TrelloClient({
      apiKey: API_KEY,
      token: TOKEN,
      fetch: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Timed out', 'TimeoutError')),
          );
        }),
    });

    const pending = failure(client.request('GET', '/cards/abc'));
    deadline.abort();

    expect((await pending).kind).toBe('unavailable');
    expect(timeout).toHaveBeenCalledWith(35_000);
    timeout.mockRestore();
  });
});

describe('rate limits', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Runs a request to its end and reports how long it waited. */
  async function run(promise: Promise<unknown>) {
    const start = Date.now();
    let waited = 0;
    const settled = promise.then(
      (value) => ({ value, error: undefined }),
      (error: unknown) => ({ value: undefined, error }),
    );
    void settled.then(() => {
      waited = Date.now() - start;
    });
    await vi.runAllTimersAsync();
    return { ...(await settled), waited };
  }

  it('waits, then sends a refused write again', async () => {
    const { client, sent } = setup([tooMany(), json({ ok: true })]);

    const { value, waited } = await run(client.request('POST', '/cards', { body: { name: 'x' } }));

    expect(value).toEqual({ ok: true });
    expect(sent).toHaveLength(2);
    expect(await sent[1]?.json()).toEqual({ name: 'x' });
    expect(waited).toBeGreaterThan(0);
  });

  it('outlasts one 10-second window, then gives up', async () => {
    const { client, sent } = setup([tooMany(), tooMany(), tooMany()]);

    const { error, waited } = await run(client.request('GET', '/cards/abc'));

    expect(error).toMatchObject({ kind: 'rate_limited', status: 429 });
    expect(sent).toHaveLength(3);
    expect(waited).toBeGreaterThanOrEqual(10_000);
    expect(waited).toBeLessThanOrEqual(12_000);
  });

  it('honours Retry-After when it is short', async () => {
    const { client } = setup([tooMany({ 'retry-after': '5' }), json({})]);

    const { waited } = await run(client.request('GET', '/cards/abc'));

    expect(waited).toBe(5000);
  });

  it('stops after two retries, however short the wait', async () => {
    const { client, sent } = setup(
      Array.from({ length: 5 }, () => tooMany({ 'retry-after': '1' })),
    );

    const { error } = await run(client.request('GET', '/cards/abc'));

    expect(error).toMatchObject({ kind: 'rate_limited' });
    expect(sent).toHaveLength(3);
  });

  it.each(['/members/me', '/search', '/search/members'])(
    'does not retry %s, whose own limit lasts 15 minutes and has no header',
    async (path) => {
      const { client, sent } = setup([
        tooMany({
          'x-rate-limit-api-token-remaining': '80',
          'x-rate-limit-api-token-interval-ms': '10000',
        }),
      ]);

      const { error, waited } = await run(client.request('GET', path));

      expect(String(error)).toContain('900 seconds');
      expect(waited).toBe(0);
      expect(sent).toHaveLength(1);
    },
  );

  it('retries /members/me when it is the token limit that is used up', async () => {
    const { client } = setup([
      tooMany({
        'x-rate-limit-api-token-remaining': '0',
        'x-rate-limit-api-token-interval-ms': '10000',
      }),
      json({ id: 'abc' }),
    ]);

    const { value } = await run(client.request('GET', '/members/me'));

    expect(value).toEqual({ id: 'abc' });
  });

  it('trusts an explicit delay over the assumed 15 minutes', async () => {
    const { client } = setup([tooMany({ 'retry-after': '5' }), json({ id: 'abc' })]);

    const { value, waited } = await run(client.request('GET', '/members/me'));

    expect(value).toEqual({ id: 'abc' });
    expect(waited).toBe(5000);
  });

  it('never waits longer than its bound in total', async () => {
    const { client, sent } = setup([
      tooMany({ 'retry-after': '7' }),
      tooMany({ 'retry-after': '7' }),
    ]);

    const { error, waited } = await run(client.request('GET', '/cards/abc'));

    expect(error).toMatchObject({ kind: 'rate_limited' });
    expect(waited).toBe(7000);
    expect(sent).toHaveLength(2);
  });

  it.each([
    ['Retry-After', { 'retry-after': '900' }],
    [
      'an exhausted limit with a long window',
      {
        'x-rate-limit-api-token-remaining': '12',
        'x-rate-limit-api-token-interval-ms': '10000',
        'x-rate-limit-api-key-remaining': '0',
        'x-rate-limit-api-key-interval-ms': '900000',
      },
    ],
  ])('fails at once and says how long to wait for %s', async (_name, headers) => {
    const { client, sent } = setup([tooMany(headers)]);

    const { error, waited } = await run(client.request('GET', '/cards/abc'));

    expect(error).toMatchObject({ kind: 'rate_limited' });
    expect(String(error)).toContain('900 seconds');
    expect(waited).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('does not wait when no request is left to retry with', async () => {
    const { client, sent } = setup([tooMany()], { maxRequests: 1 });

    const { error, waited } = await run(client.request('GET', '/cards/abc'));

    expect(error).toMatchObject({ kind: 'rate_limited' });
    expect(waited).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('counts retries against the budget', async () => {
    const { client } = setup([tooMany(), json({})], { maxRequests: 5 });

    await run(client.request('GET', '/cards/abc'));

    expect(client.remainingRequests).toBe(3);
  });
});

describe('the request budget', () => {
  it('is unlimited by default', async () => {
    const { client } = setup([json({})]);

    await client.request('GET', '/cards/abc');

    expect(client.remainingRequests).toBe(Number.POSITIVE_INFINITY);
  });

  it('stops before the request that would exceed it', async () => {
    const { client, sent } = setup([json({}), json({})], { maxRequests: 1 });
    await client.request('GET', '/cards/abc');

    const error = await failure(client.request('GET', '/cards/abc'));

    expect(error.kind).toBe('budget_exceeded');
    expect(error.message).toContain('1 request');
    expect(sent).toHaveLength(1);
    expect(client.remainingRequests).toBe(0);
  });

  it('holds when requests run at the same time', async () => {
    const { client, sent } = setup([json({}), json({})], { maxRequests: 2 });

    const results = await Promise.allSettled(
      [1, 2, 3].map(() => client.request('GET', '/cards/abc')),
    );

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect(sent).toHaveLength(2);
  });
});

describe('keeping credentials secret', () => {
  it('removes them from what Trello or the network reports', async () => {
    const { client } = setup([
      new Response(`bad ${TOKEN} and ${API_KEY}`, { status: 400 }),
      new TypeError(`failed with ${TOKEN}`),
    ]);

    for (let i = 0; i < 2; i++) {
      const error = await failure(client.request('GET', '/cards/abc'));
      const everything = inspect(error, { depth: 10, showHidden: true });
      expect(everything).not.toContain(TOKEN);
      expect(everything).not.toContain(API_KEY);
    }
  });

  it('does not show them when the client is logged', () => {
    const { client } = setup([]);

    const shown = `${inspect(client, { depth: 10, showHidden: true })}${JSON.stringify(client)}`;

    expect(shown).not.toContain(TOKEN);
    expect(shown).not.toContain(API_KEY);
  });

  it('accepts credentials pasted with surrounding spaces', async () => {
    const sent: Request[] = [];
    const client = new TrelloClient({
      apiKey: ` ${API_KEY}\n`,
      token: `${TOKEN}\n`,
      fetch: async (input, init) => {
        sent.push(new Request(input, init));
        return json({});
      },
    });

    await client.request('GET', '/members/me');

    expect(sent[0]?.headers.get('authorization')).toBe(
      `OAuth oauth_consumer_key="${API_KEY}", oauth_token="${TOKEN}"`,
    );
  });

  it.each([
    ['TRELLO_API_KEY', { apiKey: '', token: TOKEN }],
    ['TRELLO_TOKEN', { apiKey: API_KEY, token: undefined }],
    ['TRELLO_TOKEN', { apiKey: API_KEY, token: 'SECRET", x="' }],
    ['TRELLO_TOKEN', { apiKey: API_KEY, token: 'SECRET\r\nx-evil: 1' }],
  ])('names %s when it is unusable, without its value', (name, credentials) => {
    expect(() => new TrelloClient(credentials)).toThrow(name);
    expect(() => new TrelloClient(credentials)).not.toThrow('SECRET');
  });
});

describe('downloading a file', () => {
  const PATH = '/cards/abc/attachments/def/download/notes.txt';
  const STORAGE = 'https://files.trello.com/abc/notes.txt?Policy=p&Signature=s&Key-Pair-Id=k';

  function redirect(location: string): Response {
    return new Response(null, { status: 302, headers: { location } });
  }

  function text({ bytes }: { bytes: Uint8Array }): string {
    return new TextDecoder().decode(bytes);
  }

  it('returns the bytes that Trello sends', async () => {
    const { client, sent } = setup([new Response('hello')]);

    const file = await client.download(PATH, 100);

    expect(text(file)).toBe('hello');
    expect(file.complete).toBe(true);
    expect(sent[0]?.url).toBe(`https://api.trello.com/1${PATH}`);
    expect(sent[0]?.headers.get('authorization')).toContain(TOKEN);
  });

  it.each([STORAGE, 'https://trello-attachments.s3.amazonaws.com/abc/notes.txt?X-Amz-Signature=1'])(
    'follows a redirect to %s without the credentials',
    async (location) => {
      const { client, sent } = setup([redirect(location), new Response('hello')]);

      const file = await client.download(PATH, 100);

      expect(text(file)).toBe('hello');
      expect(sent.map(({ url }) => url)).toEqual([`https://api.trello.com/1${PATH}`, location]);
      expect(sent[1]?.redirect).toBe('manual');
      expect([...(sent[1]?.headers ?? [])]).toEqual([['accept', '*/*']]);
      expect(sent[1]?.url).not.toContain(TOKEN);
    },
  );

  it.each([
    'https://evil.example/notes.txt',
    'http://files.trello.com/notes.txt',
    'https://files.trello.com.evil.example/notes.txt',
    'https://other.trello.com/notes.txt',
    'https://evil-files.trello.com/notes.txt',
    'https://files.trello.com:8443/notes.txt',
    'https://files.trello.com@evil.example/notes.txt',
    'https://other-bucket.s3.amazonaws.com/notes.txt',
    'https://api.trello.com/1/members/me',
    '/1/members/me',
    'https://[',
  ])('refuses a redirect to %s', async (location) => {
    const { client, sent } = setup([redirect(location)]);

    expect((await failure(client.download(PATH, 100))).kind).toBe('unavailable');
    expect(sent).toHaveLength(1);
  });

  it('refuses a second redirect', async () => {
    const { client, sent } = setup([redirect(STORAGE), redirect(STORAGE)]);

    const error = await failure(client.download(PATH, 100));

    expect(error.kind).toBe('unavailable');
    expect(error.message).toContain('Open it in Trello');
    expect(error.message).not.toContain('ry again');
    expect(sent).toHaveLength(2);
  });

  it('does not blame the Trello account when the storage refuses', async () => {
    const { client } = setup([redirect(STORAGE), new Response('<Error/>', { status: 403 })]);

    const error = await failure(client.download(PATH, 100));

    expect(error.kind).toBe('unavailable');
    expect(error.message).toContain('storage');
  });

  it('stops reading at the limit', async () => {
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(64).fill(97)),
      cancel: () => {
        cancelled = true;
      },
    });
    const { client } = setup([new Response(endless)]);

    const file = await client.download(PATH, 100);

    expect(text(file)).toBe('a'.repeat(100));
    expect(file.complete).toBe(false);
    expect(cancelled).toBe(true);
  });

  it('knows that a file of exactly the limit is complete', async () => {
    const { client } = setup([new Response('a'.repeat(100))]);

    expect((await client.download(PATH, 100)).complete).toBe(true);
  });

  it('counts the request to the storage', async () => {
    const { client, sent } = setup([redirect(STORAGE)], { maxRequests: 1 });

    expect((await failure(client.download(PATH, 100))).kind).toBe('budget_exceeded');
    expect(sent).toHaveLength(1);
  });

  it('reports a refusal from Trello like any other', async () => {
    const { client } = setup([new Response('invalid token', { status: 401 })]);

    expect((await failure(client.download(PATH, 100))).kind).toBe('unauthorized');
  });
});
