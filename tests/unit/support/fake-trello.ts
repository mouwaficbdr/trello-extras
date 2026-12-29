import { TrelloClient } from '../../../src/trello/client.js';

export interface FakeMember {
  id: string;
  fullName: string | null;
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
  start?: string | null;
  due?: string | null;
  dueComplete?: boolean;
  cover?: FakeCover;
  attachments?: FakeAttachment[];
  /** What each custom field was last set to, by field ID. */
  customFields?: Record<string, unknown>;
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

export interface FakeCover {
  color: string | null;
  idAttachment: string | null;
  idUploadedBackground: string | null;
}

export interface FakeAttachment {
  id: string;
  name: string;
  url: string;
  isUpload: boolean;
  bytes: number | null;
  mimeType: string | null;
  isMalicious?: boolean;
  previews?: unknown[];
}

export interface FakeChecklist {
  id: string;
  name: string;
  idCard: string;
  checkItems?: { id: string; name: string }[];
}

export interface FakeAction {
  id: string;
  type: string;
  data: { text?: string; card?: { id: string; name: string; shortLink: string } };
  memberCreator?: FakeMember;
}

export interface FakeLabel {
  id: string;
  name: string | null;
  color: string | null;
  idBoard: string;
}

export type FakeField = { id: string; type: string } & Record<string, unknown>;

interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body?: Record<string, unknown>;
}

const NO_COVER: FakeCover = { color: null, idAttachment: null, idUploadedBackground: null };

/**
 * The routes in use, with the parameters that Trello's documentation gives
 * them, in the query or in a JSON body.
 */
const ROUTES: {
  method: string;
  path: RegExp;
  query: string[];
  body?: string[];
  required?: string[];
}[] = [
  {
    method: 'GET',
    path: /^\/cards\/(\w+)$/,
    query: [
      ...['fields', 'members', 'member_fields', 'board', 'board_fields'],
      ...['attachments', 'attachment_fields', 'list', 'checklists', 'checklist_fields'],
    ],
  },
  {
    method: 'PUT',
    path: /^\/cards\/(\w+)$/,
    query: ['closed', 'start', 'due', 'dueComplete'],
    body: ['start', 'due', 'dueComplete', 'cover'],
  },
  {
    method: 'POST',
    path: /^\/cards$/,
    query: [],
    body: ['idList', 'idCardSource', 'keepFromSource', 'name', 'pos'],
    required: ['idList'],
  },
  {
    method: 'POST',
    path: /^\/cards\/(\w+)\/attachments$/,
    query: [],
    body: ['url', 'name', 'setCover'],
  },
  {
    method: 'GET',
    path: /^\/cards\/(\w+)\/attachments\/\w+\/(?:previews\/\w+\/)?download\/[^/]+$/,
    query: [],
  },
  {
    method: 'PUT',
    path: /^\/cards\/([0-9a-f]{24})\/customField\/([0-9a-f]{24})\/item$/,
    query: [],
    body: ['value', 'idValue'],
  },
  { method: 'GET', path: /^\/boards\/(\w+)\/customFields$/, query: [] },
  {
    method: 'GET',
    path: /^\/checklists\/([0-9a-f]{24})$/,
    query: ['fields', 'checkItems', 'cards', 'card_fields'],
  },
  {
    method: 'POST',
    path: /^\/checklists$/,
    query: [],
    body: ['idCard', 'idChecklistSource', 'name'],
    required: ['idCard'],
  },
  { method: 'DELETE', path: /^\/checklists\/([0-9a-f]{24})$/, query: [] },
  {
    method: 'GET',
    path: /^\/actions\/([0-9a-f]{24})$/,
    query: ['fields', 'memberCreator', 'memberCreator_fields', 'member', 'display'],
  },
  { method: 'DELETE', path: /^\/actions\/([0-9a-f]{24})$/, query: [] },
  { method: 'GET', path: /^\/labels\/([0-9a-f]{24})$/, query: ['fields'] },
  { method: 'DELETE', path: /^\/labels\/([0-9a-f]{24})$/, query: [] },
  { method: 'DELETE', path: /^\/cards\/([0-9a-f]{24})$/, query: [] },
  {
    method: 'DELETE',
    path: /^\/cards\/([0-9a-f]{24})\/(?:attachments|checkItem)\/([0-9a-f]{24})$/,
    query: [],
  },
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
const ID_PARAMETERS = [
  'idCard',
  'idCardSource',
  'idChecklistSource',
  'idBoard',
  'idList',
  'idListSource',
  'idBoardSource',
  'idOrganization',
];

/** Where downloads are redirected, as the real API does. */
const STORAGE = 'https://files.trello.com';

/** The real API refuses a longer address. */
const MAX_URL_LENGTH = 8_000;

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
  /** Whether Trello says that a new list is archived. Undefined when it does not say. */
  newListClosed: boolean | undefined;
  readonly notifications: FakeNotification[] = [];
  readonly customFields = new Map<string, FakeField[]>();
  readonly checklists: FakeChecklist[] = [];
  readonly actions: FakeAction[] = [];
  readonly labels: FakeLabel[] = [];
  /** The answer to each download, by path. */
  readonly files = new Map<string, () => Response>();
  /** Turns off some effects of a write that Trello accepts. */
  readonly ignored = new Set<'cover' | 'start' | 'due' | 'dueComplete' | 'idList'>();
  /** Fields that Trello leaves out of its answer about a new card. */
  readonly unsaid = new Set<'closed'>();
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

  client(options: { maxRequests?: number; allowDeletes?: boolean } = {}): TrelloClient {
    return new TrelloClient({
      apiKey: 'fake-api-key',
      token: 'fake-token',
      fetch: async (url, init) => {
        if (url.startsWith(STORAGE)) return this.#serve(url, init);
        if (url.length > MAX_URL_LENGTH) return new Response('', { status: 414 });
        const body = init.body === undefined ? undefined : JSON.parse(String(init.body));
        return this.#answer(init.method ?? 'GET', new URL(url), body);
      },
      ...options,
    });
  }

  /** The calls that change something, as "METHOD /path?query" and the body, if any. */
  get writes(): string[] {
    return this.calls
      .filter(({ method }) => method !== 'GET')
      .map(({ method, path, query, body }) => {
        const search = new URLSearchParams(query).toString();
        return `${method} ${path}${search === '' ? '' : `?${search}`}${body ? ` ${JSON.stringify(body)}` : ''}`;
      });
  }

  #delete(id: string): Response {
    const holders: { id: string }[][] = [
      ...[this.cards, this.checklists, this.actions, this.labels],
      ...this.cards.map((card) => card.attachments ?? []),
      ...this.checklists.map((checklist) => checklist.checkItems ?? []),
    ];
    for (const items of holders) {
      const index = items.findIndex((item) => item.id === id);
      if (index === -1) continue;
      items.splice(index, 1);
      return Response.json({});
    }
    return notFound();
  }

  #serve(url: string, init: RequestInit): Response {
    if (new Headers(init.headers).has('authorization')) {
      this.violations.push('credentials sent to the storage');
    }
    return this.files.get(url.slice(STORAGE.length))?.() ?? notFound();
  }

  async #answer(
    method: string,
    url: URL,
    body: Record<string, unknown> | undefined,
  ): Promise<Response> {
    const path = url.pathname.replace(/^\/1/, '');
    const query = Object.fromEntries(url.searchParams);
    this.calls.push({ method, path, query, ...(body && { body }) });

    const route = ROUTES.find((known) => known.method === method && known.path.test(path));
    if (route === undefined) this.violations.push(`route: ${method} ${path}`);
    if (route === undefined) return notFound();
    for (const name of Object.keys(query)) {
      if (!route.query.includes(name)) this.violations.push(`parameter: ${name} on ${path}`);
    }
    const parameters: Record<string, unknown> = { ...query, ...body };
    for (const name of ID_PARAMETERS) {
      if (name in parameters && !/^[0-9a-f]{24}$/.test(String(parameters[name]))) {
        this.violations.push(`not an ID: ${name} on ${path}`);
      }
    }
    for (const name of route.required ?? []) {
      if (!(name in parameters)) this.violations.push(`missing: ${name} on ${path}`);
    }
    for (const name of Object.keys(body ?? {})) {
      if (!route.body?.includes(name)) this.violations.push(`body: ${name} on ${path}`);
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
    if (path.endsWith('/customFields')) return found(this.customFields.get(first));
    if (path.startsWith('/boards/')) return this.#answerBoard(method, path, first, second, query);
    if (method === 'DELETE' && !path.includes('/idMembers/')) return this.#delete(second || first);
    if (path.startsWith('/actions/')) return found(this.actions.find(({ id }) => id === first));
    if (path.startsWith('/labels/')) return found(this.labels.find(({ id }) => id === first));
    if (path.startsWith('/checklists')) return this.#checklist(method, first, parameters);
    if (path === '/cards') return this.#copy(parameters);

    const card = this.#card(first);
    if (card === undefined) return notFound();
    if (path.includes('/download/')) {
      return new Response(null, { status: 302, headers: { location: `${STORAGE}${path}` } });
    }
    if (path.includes('/customField/')) return this.#setField(card, second, body ?? {});
    if (path.endsWith('/attachments')) return this.#attach(card, parameters);
    if (method === 'GET') return Response.json(this.#show(card, query));
    if (method === 'PUT') return this.#update(card, query, body ?? {});
    if (method === 'POST') return this.#add(card, query.value ?? '');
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
      return Response.json({ ...copy, closed: this.newListClosed });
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

  #card(reference: string | undefined): FakeCard | undefined {
    return this.cards.find(({ id, shortLink }) => id === reference || shortLink === reference);
  }

  #add(card: FakeCard, member: string): Response {
    if (card.idMembers.includes(member)) {
      return new Response('refused', { status: 400 });
    }
    card.idMembers.push(member);
    return Response.json([]);
  }

  #update(card: FakeCard, query: Record<string, string>, body: Record<string, unknown>): Response {
    if (query.closed !== undefined) card.closed = query.closed === 'true';
    const { cover } = body;
    for (const name of ['start', 'due', 'dueComplete'] as const) {
      const value = query[name] ?? body[name];
      // Trello skips a null in a JSON body, and reads "null" in a query.
      if (value === undefined || value === null || this.ignored.has(name)) continue;
      const read = value === 'null' ? null : value;
      Object.assign(card, { [name]: name === 'dueComplete' ? String(read) === 'true' : read });
    }
    if (cover !== undefined && !this.ignored.has('cover')) {
      card.cover = { ...NO_COVER, ...(cover === '' ? {} : (cover as Partial<FakeCover>)) };
    }
    return Response.json(this.#show(card, {}));
  }

  #attach(card: FakeCard, body: Record<string, unknown>): Response {
    const url = String(body.url);
    const attachment: FakeAttachment = {
      id: id(9000 + this.calls.length),
      name: String(body.name ?? url),
      url,
      isUpload: false,
      bytes: null,
      mimeType: '',
      previews: [],
    };
    card.attachments = [...(card.attachments ?? []), attachment];
    if (body.setCover === true && !this.ignored.has('cover')) {
      card.cover = { ...NO_COVER, idAttachment: attachment.id };
    }
    return Response.json(attachment);
  }

  /** Accepts a value only in the form that the type of the field calls for. */
  #setField(card: FakeCard, idField: string, body: Record<string, unknown>): Response {
    const field = this.customFields.get(card.idBoard)?.find((known) => known.id === idField);
    if (field === undefined) return notFound();
    const key = { text: 'text', number: 'number', date: 'date', checkbox: 'checked' }[field.type];
    const cleared = body.value === '' && body.idValue === '';
    const { value } = body;
    const valid =
      key === undefined
        ? typeof body.idValue === 'string' && value === undefined
        : typeof value === 'object' &&
          value !== null &&
          Object.keys(value).join() === key &&
          typeof Object.values(value)[0] === 'string';
    if (!cleared && !valid)
      return new Response('Invalid custom field item value.', { status: 400 });
    card.customFields = { ...card.customFields, [idField]: cleared ? undefined : body };
    return Response.json({});
  }

  #copy(body: Record<string, unknown>): Response {
    const source = this.cards.find((card) => card.id === body.idCardSource);
    if (source === undefined || typeof body.idList !== 'string') {
      return new Response('invalid value for idCardSource', { status: 400 });
    }
    const copy: FakeCard = {
      ...source,
      id: id(8000 + this.cards.length),
      shortLink: `copy000${this.cards.length}`,
      name: String(body.name ?? ''),
      ...(!this.ignored.has('idList') && { idList: body.idList }),
    };
    this.cards.push(copy);
    const said = Object.entries(this.#show(copy, {})).filter(
      ([field]) => !this.unsaid.has(field as 'closed'),
    );
    return Response.json(Object.fromEntries(said));
  }

  #checklist(method: string, idChecklist: string, body: Record<string, unknown>): Response {
    const source = this.checklists.find(({ id }) => id === (idChecklist || body.idChecklistSource));
    if (source === undefined) return notFound();
    if (method === 'GET') {
      const holders = this.cards.filter((card) => card.id === source.idCard);
      const cards = holders.map((card) => this.#show(card, {}));
      return Response.json({ ...source, ...(body.cards === 'all' && { cards }) });
    }
    const card = this.cards.find(({ id }) => id === body.idCard);
    if (card === undefined) return new Response('invalid value for idCard', { status: 400 });
    const copy = {
      id: id(7000 + this.checklists.length),
      name: String(body.name ?? ''),
      idCard: card.id,
    };
    this.checklists.push(copy);
    return Response.json(copy);
  }

  /** Returns the requested fields only, as Trello does. */
  #show(card: FakeCard, query: Record<string, string>): Record<string, unknown> {
    const all: Record<string, unknown> = {
      ...card,
      closed: card.closed ?? false,
      shortUrl: `https://trello.com/c/${card.shortLink}`,
    };
    const fields = (query.fields?.split(',') ?? Object.keys(all)).filter(
      (field) => field !== 'attachments',
    );
    const people = [this.me, ...[...this.boards.values()].flat()];
    return {
      id: card.id,
      ...Object.fromEntries(fields.map((field) => [field, all[field]])),
      ...(query.board === 'true' && {
        board: pick(query.board_fields, {
          id: card.idBoard,
          name: this.boardNames.get(card.idBoard),
          closed: this.boardDetails.get(card.idBoard)?.closed ?? false,
        }),
      }),
      ...(query.list === 'true' && { list: this.lists.find((list) => list.id === card.idList) }),
      ...(query.attachments === 'true' && { attachments: card.attachments ?? [] }),
      ...(query.checklists === 'all' && {
        checklists: this.checklists.filter(({ idCard }) => idCard === card.id),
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

function found(item: object | undefined): Response {
  return item ? Response.json(item) : notFound();
}

/** The requested fields only, with the ID that Trello always adds. */
function pick<T extends { id: string }>(fields: string | undefined, item: T): object {
  if (fields === undefined) return item;
  const names = ['id', ...fields.split(',')];
  return Object.fromEntries(Object.entries(item).filter(([name]) => names.includes(name)));
}
