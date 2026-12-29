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
  idList?: string;
  closed?: boolean;
}

export interface FakeList {
  id: string;
  name: string;
  idBoard: string;
  closed: boolean;
}

/** What only some tools need to know about a board. */
export interface FakeBoardDetails {
  shortLink?: string;
  closed?: boolean;
  idOrganization?: string | null;
  memberships?: { idMember: string; memberType: string; deactivated?: boolean }[];
}

export interface FakeNotification {
  id: string;
  unread: boolean;
  [field: string]: unknown;
}

interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
}

/** The routes in use, with the query parameters that Trello's OpenAPI description gives them. */
const ROUTES: { method: string; path: RegExp; query: string[]; required?: string[] }[] = [
  {
    method: 'GET',
    path: /^\/cards\/(\w+)$/,
    query: ['fields', 'members', 'member_fields', 'board', 'board_fields', 'list'],
  },
  { method: 'PUT', path: /^\/cards\/(\w+)$/, query: ['closed'] },
  { method: 'POST', path: /^\/cards\/(\w+)\/idMembers$/, query: ['value'] },
  { method: 'DELETE', path: /^\/cards\/(\w+)\/idMembers\/(\w+)$/, query: [] },
  { method: 'GET', path: /^\/boards\/(\w+)\/members$/, query: [] },
  { method: 'GET', path: /^\/members\/(\w+)$/, query: ['fields'] },
  { method: 'GET', path: /^\/lists\/(\w+)$/, query: ['fields'] },
  { method: 'PUT', path: /^\/lists\/(\w+)$/, query: ['closed'] },
  // "fields" is not in the description of this route, but clients commonly send it.
  { method: 'GET', path: /^\/lists\/(\w+)\/cards$/, query: ['fields'] },
  {
    method: 'POST',
    path: /^\/lists$/,
    query: ['name', 'idBoard', 'idListSource', 'pos'],
    required: ['name', 'idBoard'],
  },
  {
    method: 'POST',
    path: /^\/lists\/(\w+)\/moveAllCards$/,
    query: ['idBoard', 'idList'],
    required: ['idBoard', 'idList'],
  },
  { method: 'POST', path: /^\/lists\/(\w+)\/archiveAllCards$/, query: [] },
  { method: 'GET', path: /^\/boards\/(\w+)$/, query: ['fields'] },
  { method: 'PUT', path: /^\/boards\/(\w+)$/, query: ['closed'] },
  {
    method: 'POST',
    path: /^\/boards$/,
    query: ['name', 'idBoardSource', 'idOrganization', 'keepFromSource', 'prefs_permissionLevel'],
    required: ['name'],
  },
  { method: 'GET', path: /^\/boards\/(\w+)\/lists$/, query: ['filter', 'fields'] },
  {
    method: 'PUT',
    path: /^\/boards\/(\w+)\/members$/,
    query: ['email', 'type'],
    required: ['email'],
  },
  {
    method: 'PUT',
    path: /^\/boards\/(\w+)\/members\/(\w+)$/,
    query: ['type'],
    required: ['type'],
  },
  { method: 'GET', path: /^\/organizations\/(\w+)\/members$/, query: [] },
  {
    method: 'GET',
    path: /^\/members\/me\/notifications$/,
    query: ['read_filter', 'limit', 'before', 'fields', 'memberCreator', 'memberCreator_fields'],
  },
  { method: 'POST', path: /^\/notifications\/all\/read$/, query: ['read', 'ids'] },
  { method: 'PUT', path: /^\/notifications\/(\w+)$/, query: ['unread'], required: ['unread'] },
];

/** Parameters that Trello documents as IDs, where a short link may not work. */
const ID_PARAMETERS = ['idBoard', 'idList', 'idListSource', 'idBoardSource', 'idOrganization'];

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
  readonly boardDetails = new Map<string, FakeBoardDetails>();
  readonly lists: FakeList[] = [];
  readonly workspaces = new Map<string, FakeMember[]>();
  /** People with an account who share nothing with this one. */
  readonly strangers: FakeMember[] = [];
  readonly invited: string[] = [];
  /** What Trello says about the visibility of a new board. */
  newBoardPrefs: { permissionLevel: string } | undefined = { permissionLevel: 'private' };
  readonly notifications: FakeNotification[] = [];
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
      if (ID_PARAMETERS.includes(name) && !/^[0-9a-f]{24}$/.test(query[name] ?? '')) {
        this.violations.push(`not an ID: ${name} on ${path}`);
      }
    }
    for (const name of route.required ?? []) {
      if (!(name in query)) this.violations.push(`missing: ${name} on ${path}`);
    }

    await this.#hooks.get(`${method} ${path}`)?.();
    const failure = this.#failures.find(({ call }) => call === `${method} ${path}`);
    if (failure) return new Response(failure.body, { status: failure.status });

    const [, first = '', second = ''] = route.path.exec(path) ?? [];
    if (path === '/members/me') return Response.json(this.me);
    if (path === '/members/me/notifications') return this.#listNotifications(query);
    if (path.startsWith('/members/')) return this.#person(first);
    if (path.startsWith('/organizations/')) return found(this.workspaces.get(first));
    if (path.startsWith('/notifications/')) return this.#markRead(first);
    if (path.startsWith('/lists')) return this.#answerList(method, path, first, query);
    if (path === '/boards') return this.#copyBoard(query);
    if (method === 'GET' && path.endsWith('/members')) return found(this.boards.get(first));
    if (path.startsWith('/boards/')) return this.#answerBoard(method, path, first, second, query);
    const card = this.cards.find((known) => known.id === first || known.shortLink === first);
    if (card === undefined) return notFound();
    if (method === 'GET') return Response.json(this.#show(card, query));
    if (method === 'POST') return this.#add(card, query.value ?? '');
    if (method === 'PUT') {
      card.closed = query.closed === 'true';
      return Response.json({ id: card.id });
    }
    if (!card.idMembers.includes(second)) return new Response('refused', { status: 400 });
    card.idMembers = card.idMembers.filter((member) => member !== second);
    return Response.json({});
  }

  #person(reference: string): Response {
    const everyone = [this.me, ...this.strangers, ...[...this.workspaces.values()].flat()];
    return found(everyone.find(({ id, username }) => id === reference || username === reference));
  }

  #listNotifications(query: Record<string, string>): Response {
    const start = this.notifications.findIndex(({ id }) => id === query.before) + 1;
    return Response.json(
      this.notifications
        .slice(start)
        .filter(({ unread }) => query.read_filter !== 'unread' || unread)
        .slice(0, Number(query.limit ?? 50)),
    );
  }

  #markRead(reference: string): Response {
    const marked = this.notifications.filter(({ id }) => reference === '' || id === reference);
    if (reference !== '' && marked.length === 0) return notFound();
    for (const notification of marked) notification.unread = false;
    return Response.json({});
  }

  #answerList(
    method: string,
    path: string,
    reference: string,
    query: Record<string, string>,
  ): Response {
    if (path === '/lists') {
      const copy = { id: id(9001), name: query.name ?? '', idBoard: query.idBoard ?? '' };
      this.lists.push({ ...copy, closed: false });
      return Response.json(copy);
    }
    const list = this.lists.find((known) => known.id === reference);
    if (list === undefined) return notFound();
    const cards = this.cards.filter(({ idList, closed }) => idList === list.id && !closed);
    if (path.endsWith('/cards'))
      return Response.json(cards.map((card) => pick(query.fields, card)));
    if (path.endsWith('/archiveAllCards')) for (const card of cards) card.closed = true;
    else if (path.endsWith('/moveAllCards')) {
      for (const card of cards) {
        card.idList = query.idList ?? '';
        card.idBoard = query.idBoard ?? '';
      }
    } else if (method === 'PUT') list.closed = query.closed === 'true';
    return Response.json(pick(query.fields, list));
  }

  #copyBoard(query: Record<string, string>): Response {
    const copy = { id: id(9002), shortLink: 'copy0001', name: query.name };
    return Response.json({
      ...copy,
      shortUrl: `https://trello.com/b/${copy.shortLink}`,
      prefs: this.newBoardPrefs,
    });
  }

  #answerBoard(
    method: string,
    path: string,
    reference: string,
    member: string,
    query: Record<string, string>,
  ): Response {
    const board = [...this.boardNames.keys()].find(
      (known) => known === reference || this.boardDetails.get(known)?.shortLink === reference,
    );
    if (board === undefined) return notFound();
    const details = this.boardDetails.get(board) ?? {};
    if (path.endsWith('/lists')) {
      const lists = this.lists.filter(({ idBoard }) => idBoard === board);
      return Response.json(lists.filter(({ closed }) => query.filter !== 'closed' || closed));
    }
    if (query.email !== undefined) this.invited.push(query.email);
    else if (member !== '') {
      details.memberships = [
        ...(details.memberships ?? []).filter(({ idMember }) => idMember !== member),
        { idMember: member, memberType: query.type ?? '' },
      ];
    } else if (method === 'PUT') details.closed = query.closed === 'true';
    this.boardDetails.set(board, details);
    return Response.json(
      pick(query.fields, {
        id: board,
        name: this.boardNames.get(board),
        shortUrl: `https://trello.com/b/${details.shortLink ?? 'board000'}`,
        closed: details.closed ?? false,
        idOrganization: details.idOrganization ?? null,
        memberships: details.memberships ?? [],
      }),
    );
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
      closed: card.closed ?? false,
      shortUrl: `https://trello.com/c/${card.shortLink}`,
    };
    const fields = query.fields?.split(',') ?? Object.keys(all);
    const people = [this.me, ...[...this.boards.values()].flat()];
    return {
      id: card.id,
      ...Object.fromEntries(fields.map((field) => [field, all[field]])),
      ...(query.board === 'true' && {
        board: {
          id: card.idBoard,
          name: this.boardNames.get(card.idBoard),
          closed: this.boardDetails.get(card.idBoard)?.closed ?? false,
        },
      }),
      ...(query.list === 'true' && { list: this.lists.find((list) => list.id === card.idList) }),
      ...(query.members === 'true' && {
        members: card.idMembers.map((member) => people.find((person) => person.id === member)),
      }),
    };
  }
}

function notFound(): Response {
  return new Response('The requested resource was not found.', { status: 404 });
}

function found(item: object | undefined): Response {
  return item ? Response.json(item) : notFound();
}

/** The requested fields only, with the ID that Trello always adds. */
function pick<T extends { id: string }>(fields: string | undefined, item: T): object {
  if (fields === undefined) return item;
  const names = ['id', ...fields.split(',')];
  return Object.fromEntries(Object.entries(item).filter(([name]) => names.includes(name)));
}
