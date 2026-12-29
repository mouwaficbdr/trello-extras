import { TrelloClient } from '../../../src/trello/client.js';

export interface FakeMember {
  id: string;
  fullName: string;
  username: string;
}

export interface FakeCard {
  id: string;
  shortLink: string;
  name: string;
  idBoard: string;
  idMembers: string[];
}

interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
}

/** The routes in use, with the query parameters that Trello's OpenAPI description gives them. */
const ROUTES: { method: string; path: RegExp; query: string[] }[] = [
  {
    method: 'GET',
    path: /^\/cards\/(\w+)$/,
    query: ['fields', 'members', 'member_fields', 'board', 'board_fields'],
  },
  { method: 'POST', path: /^\/cards\/(\w+)\/idMembers$/, query: ['value'] },
  { method: 'DELETE', path: /^\/cards\/(\w+)\/idMembers\/(\w+)$/, query: [] },
  { method: 'GET', path: /^\/boards\/(\w+)\/members$/, query: [] },
  { method: 'GET', path: /^\/members\/(me)$/, query: ['fields'] },
];

/** A distinct, valid Trello ID for each number. */
export function id(n: number): string {
  return n.toString(16).padStart(24, '0');
}

/**
 * An in-memory Trello. Requests that the real API does not document end up in
 * `violations`, which each test must find empty.
 */
export class FakeTrello {
  readonly cards: FakeCard[] = [];
  readonly boards = new Map<string, FakeMember[]>();
  readonly boardNames = new Map<string, string>();
  readonly violations: string[] = [];
  readonly calls: Call[] = [];
  me: FakeMember = { id: id(1), fullName: 'Me Myself', username: 'me_myself' };
  readonly #failures: { call: string; status: number; body: string }[] = [];
  readonly #hooks = new Map<string, () => void | Promise<void>>();

  /** Makes every call to "METHOD /path" fail. */
  fail(call: string, status: number, body = ''): void {
    this.#failures.push({ call, status, body });
  }

  /** Runs something just before "METHOD /path" is answered, such as a change by someone else. */
  before(call: string, run: () => void | Promise<void>): void {
    this.#hooks.set(call, run);
  }

  client(options: { maxRequests?: number } = {}): TrelloClient {
    return new TrelloClient({
      apiKey: 'fake-api-key',
      token: 'fake-token',
      fetch: async (url, init) => this.#answer(init.method ?? 'GET', new URL(url)),
      ...options,
    });
  }

  /** The calls that change something, as "METHOD /path?query". */
  get writes(): string[] {
    return this.calls
      .filter(({ method }) => method !== 'GET')
      .map(({ method, path, query }) => {
        const search = new URLSearchParams(query).toString();
        return `${method} ${path}${search === '' ? '' : `?${search}`}`;
      });
  }

  async #answer(method: string, url: URL): Promise<Response> {
    const path = url.pathname.replace(/^\/1/, '');
    const query = Object.fromEntries(url.searchParams);
    this.calls.push({ method, path, query });

    const route = ROUTES.find((known) => known.method === method && known.path.test(path));
    if (route === undefined) this.violations.push(`route: ${method} ${path}`);
    if (route === undefined) return notFound();
    for (const name of Object.keys(query)) {
      if (!route.query.includes(name)) this.violations.push(`parameter: ${name} on ${path}`);
    }

    await this.#hooks.get(`${method} ${path}`)?.();
    const failure = this.#failures.find(({ call }) => call === `${method} ${path}`);
    if (failure) return new Response(failure.body, { status: failure.status });

    const [, first = '', second = ''] = route.path.exec(path) ?? [];
    if (path.startsWith('/members/')) return Response.json(this.me);
    if (path.startsWith('/boards/')) {
      const members = this.boards.get(first);
      return members ? Response.json(members) : notFound();
    }
    const card = this.cards.find((known) => known.id === first || known.shortLink === first);
    if (card === undefined) return notFound();
    if (method === 'GET') return Response.json(this.#show(card, query));
    if (method === 'POST') return this.#add(card, query.value ?? '');
    if (!card.idMembers.includes(second)) return new Response('refused', { status: 400 });
    card.idMembers = card.idMembers.filter((member) => member !== second);
    return Response.json({});
  }

  #add(card: FakeCard, member: string): Response {
    if (card.idMembers.includes(member)) {
      return new Response('refused', { status: 400 });
    }
    card.idMembers.push(member);
    return Response.json([]);
  }

  /** Returns the requested fields only, as Trello does. */
  #show(card: FakeCard, query: Record<string, string>): Record<string, unknown> {
    const all: Record<string, unknown> = {
      ...card,
      shortUrl: `https://trello.com/c/${card.shortLink}`,
    };
    const fields = query.fields?.split(',') ?? Object.keys(all);
    const people = [this.me, ...[...this.boards.values()].flat()];
    return {
      id: card.id,
      ...Object.fromEntries(fields.map((field) => [field, all[field]])),
      ...(query.board === 'true' && {
        board: { id: card.idBoard, name: this.boardNames.get(card.idBoard) },
      }),
      ...(query.members === 'true' && {
        members: card.idMembers.map((member) => people.find((person) => person.id === member)),
      }),
    };
  }
}

function notFound(): Response {
  return new Response('The requested resource was not found.', { status: 404 });
}
