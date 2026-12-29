import { TrelloError } from './errors.js';

const BASE_URL = 'https://api.trello.com/1';

/** One or more segments, none of which a URL parser would resolve as "." or "..". */
const SAFE_PATH = /^(?:\/(?!(?:\.|%2e){1,2}(?:\/|$))(?:[\w.~!'()*-]|%[0-9a-f]{2})+)+$/i;

/** Anything that could leave its quotes in the Authorization header is refused. */
const SAFE_CREDENTIAL = /^[\w.~-]+$/;

/** Trello itself gives up on a read after 30 seconds. */
const TIMEOUT_MS = 35_000;

/** Trello counts requests over 10 seconds, so together these outlast one window. */
const RETRY_DELAYS_MS = [2_000, 8_500];
const MAX_TOTAL_WAIT_MS = 12_000;

/** These routes also have a limit of their own, which no response header reports. */
const SLOW_LIMIT_PATH = /^\/(?:members\/[^/]+|search(?:\/members)?)$/;
const SLOW_LIMIT_WINDOW_MS = 900_000;

/** Takes someone off a card, which deletes nothing. */
const UNASSIGN_PATH = /^\/cards\/[^/]+\/idMembers\/[^/]+$/;

/** What can be deleted when that is allowed: never a board or a workspace. */
const DELETABLE_PATH = /^\/(?:actions|cards|checklists|labels)\//;

const MAX_DETAIL_LENGTH = 200;

/** Where Trello keeps uploaded files: the first two today, the last in older reports. */
const STORAGE_HOSTS: ReadonlySet<string> = new Set([
  'files.trello.com',
  'files-dl.trello.com',
  'trello-attachments.s3.amazonaws.com',
]);

const CHECK_FIRST = 'The change may have been applied. Check in Trello before trying again.';

export type TrelloMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface TrelloRequestOptions {
  /** Undefined values are left out. To send null, use the body. */
  query?: Record<string, string | number | boolean | undefined>;
  /** Sent as JSON. */
  body?: unknown;
}

export interface Download {
  bytes: Uint8Array;
  /** False when the file goes on after these bytes. */
  complete: boolean;
}

export interface TrelloClientOptions {
  /** Undefined is refused like an empty value, so that settings can be passed as they are. */
  apiKey: string | undefined;
  token: string | undefined;
  fetch?: (input: string, init: RequestInit) => Promise<Response>;
  /**
   * How many HTTP requests this client may send in its lifetime, retries
   * included. Unlimited by default. Where the host caps the requests of one
   * invocation, create one client per invocation and pass that cap.
   */
  maxRequests?: number;
  /** Whether this client may delete for good. False by default. */
  allowDeletes?: boolean;
}

export class TrelloClient {
  // Private fields stay out of logs and JSON, unlike TypeScript's "private".
  readonly #apiKey: string;
  readonly #token: string;
  readonly #fetch: NonNullable<TrelloClientOptions['fetch']>;
  readonly #maxRequests: number;
  readonly #allowDeletes: boolean;
  #sent = 0;

  constructor(options: TrelloClientOptions) {
    this.#apiKey = readCredential('TRELLO_API_KEY', options.apiKey);
    this.#token = readCredential('TRELLO_TOKEN', options.token);
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#maxRequests = options.maxRequests ?? Number.POSITIVE_INFINITY;
    this.#allowDeletes = options.allowDeletes ?? false;
  }

  /** How many more HTTP requests this client may send. */
  get remainingRequests(): number {
    return this.#maxRequests - this.#sent;
  }

  /**
   * Calls the Trello REST API and returns the parsed JSON.
   * Only a rate-limited request is sent again, because Trello did not act on it.
   *
   * @param path Starts with "/". Build it with the `path` template tag.
   * @throws {TrelloError}
   */
  async request<T>(
    method: TrelloMethod,
    path: string,
    options: TrelloRequestOptions = {},
  ): Promise<T> {
    const url = buildUrl(path, options.query);
    if (method === 'DELETE') this.#ensureDeletable(path);
    const { response, content } = await this.#call(method, path, url, options.body, readText);
    if (!response.ok) this.#refuse(method, response.status, this.#detail(content));
    if (content === '') return undefined as T;
    try {
      return JSON.parse(content) as T;
    } catch {
      throw unavailable(method, 'Trello sent an answer that is not JSON.', response.status);
    }
  }

  /**
   * Downloads the start of a file, up to a number of bytes.
   * Trello may point to its file storage, which never receives the credentials.
   *
   * @throws {TrelloError}
   */
  async download(path: string, maxBytes: number): Promise<Download> {
    const read = async (response: Response) =>
      response.ok ? readBytes(response, maxBytes) : readText(response);

    const { response, content } = await this.#call('GET', path, buildUrl(path), undefined, read);
    if (typeof content !== 'string') return content;
    if (response.status < 300 || response.status > 399) {
      this.#refuse('GET', response.status, this.#detail(content));
    }

    const storage = storageUrl(response.headers.get('location'));
    const stored = await this.#send('GET', storage, { accept: '*/*' }, undefined, read);
    if (typeof stored.content !== 'string') return stored.content;
    const { status } = stored.response;
    if (status >= 300 && status < 400) {
      throw new TrelloError(
        'unavailable',
        'Trello redirects this file more than once, which this server does not follow. Open it in Trello instead.',
        status,
      );
    }
    throw unavailable('GET', `The file storage of Trello did not send it (HTTP ${status}).`);
  }

  #ensureDeletable(path: string): void {
    if (UNASSIGN_PATH.test(path)) return;
    if (!DELETABLE_PATH.test(path)) {
      throw new TrelloError('invalid_input', 'This server never deletes this kind of item.');
    }
    if (!this.#allowDeletes) {
      throw new TrelloError(
        'invalid_input',
        'Nothing was deleted: this server only deletes when ALLOW_DELETES is set to true.',
      );
    }
  }

  /** Sends a request to the API, again when it was rate-limited. */
  async #call<T>(
    method: TrelloMethod,
    path: string,
    url: string,
    body: unknown,
    read: (response: Response) => Promise<T>,
  ): Promise<{ response: Response; content: T }> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `OAuth oauth_consumer_key="${this.#apiKey}", oauth_token="${this.#token}"`,
      ...(body !== undefined && { 'content-type': 'application/json' }),
    };
    let waited = 0;

    for (let attempt = 0; ; attempt++) {
      const answer = await this.#send(method, url, headers, body, read);
      const { response } = answer;
      if (response.status !== 429) return answer;

      const required = requiredWait(path, response.headers);
      const delay = required.retryAfter ?? RETRY_DELAYS_MS[attempt];
      if (
        delay === undefined ||
        attempt >= RETRY_DELAYS_MS.length ||
        waited + delay > MAX_TOTAL_WAIT_MS ||
        (required.window ?? 0) > MAX_TOTAL_WAIT_MS ||
        this.remainingRequests < 1
      ) {
        throw rateLimited(required.retryAfter ?? required.window);
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      waited += delay;
    }
  }

  /** Sends one request, with these headers only. */
  async #send<T>(
    method: TrelloMethod,
    url: string,
    headers: Record<string, string>,
    body: unknown,
    read: (response: Response) => Promise<T>,
  ): Promise<{ response: Response; content: T }> {
    if (this.remainingRequests < 1) {
      const count = this.#maxRequests;
      throw new TrelloError(
        'budget_exceeded',
        `Not sent: this call already used its ${count} ${count === 1 ? 'request' : 'requests'} to Trello. Ask for fewer items at a time.`,
      );
    }
    this.#sent++;

    // Workers reject a fetch called as a method of another object.
    const send = this.#fetch;
    try {
      const response = await send(url, {
        method,
        headers,
        // Following a redirect could hand the credentials to another host.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { response, content: await read(response) };
    } catch {
      // The original error is dropped: it could quote the request headers.
      throw unavailable(method, 'Trello could not be reached.');
    }
  }

  #refuse(method: TrelloMethod, status: number, detail: string): never {
    const reason = detail === '' ? '' : ` Trello says: ${detail}`;

    if (status === 401 && /invalid key/i.test(detail)) {
      throw new TrelloError(
        'unauthorized',
        'Trello rejected the API key. Check TRELLO_API_KEY.',
        status,
      );
    }
    if (status === 401 && /(?:invalid|expired).*token/i.test(detail)) {
      throw new TrelloError(
        'unauthorized',
        'Trello rejected the token: it is invalid, expired or revoked. Create a new one and update TRELLO_TOKEN.',
        status,
      );
    }
    if (status === 401 || status === 403) {
      throw new TrelloError(
        'forbidden',
        `Trello refused access. The account may lack the permission, or the token may be read-only.${reason}`,
        status,
      );
    }
    if (status === 404) {
      throw new TrelloError(
        'not_found',
        'Trello did not find this item. It may be deleted, or not visible to this account.',
        status,
      );
    }
    if (status >= 400 && status < 500 && status !== 408 && status !== 449) {
      throw new TrelloError(
        'rejected',
        `Trello refused the request (HTTP ${status}).${reason}`,
        status,
      );
    }
    throw unavailable(
      method,
      `Trello did not complete the request (HTTP ${status}).${reason}`,
      status,
    );
  }

  /** The reason Trello gives, on one line, without markup or credentials. */
  #detail(text: string): string {
    let detail = text;
    try {
      const { message, error } = JSON.parse(text) ?? {};
      detail = [message, error].find((part) => typeof part === 'string') ?? '';
    } catch {
      // Most Trello errors are plain text.
    }
    if (detail.trimStart().startsWith('<')) return '';
    return detail
      .replaceAll(this.#token, '[token]')
      .replaceAll(this.#apiKey, '[key]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_DETAIL_LENGTH);
  }
}

function readCredential(name: string, value: string | undefined): string {
  const credential = value?.trim() ?? '';
  if (SAFE_CREDENTIAL.test(credential)) return credential;
  throw new TrelloError(
    'invalid_input',
    credential === ''
      ? `${name} is empty.`
      : `${name} contains characters that no Trello credential has. Copy it again.`,
  );
}

function buildUrl(path: string, query?: TrelloRequestOptions['query']): string {
  if (!SAFE_PATH.test(path)) {
    throw new TrelloError(
      'invalid_input',
      `${JSON.stringify(path.slice(0, 100))} is not a valid Trello API path.`,
    );
  }
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.append(name, String(value));
  }
  const search = params.toString();
  return `${BASE_URL}${path}${search === '' ? '' : `?${search}`}`;
}

async function readText(response: Response): Promise<string> {
  return response.text().catch((error: unknown) => {
    // The status of a refusal is enough to know that nothing changed.
    if (response.ok) throw error;
    return '';
  });
}

async function readBytes(response: Response, maxBytes: number): Promise<Download> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early cancels the rest of the transfer.
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > maxBytes) break;
  }

  const bytes = new Uint8Array(Math.min(size, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - offset);
    bytes.set(part, offset);
    offset += part.length;
  }
  return { bytes, complete: size <= maxBytes };
}

/** Accepts a redirect to the file storage of Trello, and nothing else. */
function storageUrl(location: string | null): string {
  const url = URL.parse(location ?? '');
  if (url?.protocol === 'https:' && url.port === '' && STORAGE_HOSTS.has(url.hostname)) {
    return url.href;
  }
  const host = url?.hostname ? ` (${url.hostname.slice(0, MAX_DETAIL_LENGTH)})` : '';
  throw new TrelloError(
    'unavailable',
    `Trello keeps this file at an address that this server does not know${host}, so it was not downloaded.`,
  );
}

/**
 * What the headers of a 429 say about waiting, in milliseconds:
 * an explicit delay, and the longest window among the limits that are used up.
 */
function requiredWait(
  path: string,
  headers: Headers,
): {
  retryAfter: number | undefined;
  window: number | undefined;
} {
  const seconds = Number(headers.get('retry-after'));
  const retryAfter = seconds > 0 ? seconds * 1000 : undefined;
  let window: number | undefined;
  headers.forEach((value, name) => {
    const limit = /^(x-rate-limit-.+)-remaining$/.exec(name)?.[1];
    if (limit === undefined || Number(value) > 0) return;
    const interval = Number(headers.get(`${limit}-interval-ms`));
    if (interval > (window ?? 0)) window = interval;
  });
  if (window === undefined && retryAfter === undefined && SLOW_LIMIT_PATH.test(path))
    window = SLOW_LIMIT_WINDOW_MS;
  return { retryAfter, window };
}

function rateLimited(wait: number | undefined): TrelloError {
  const duration = wait === undefined ? 'a moment' : `up to ${Math.ceil(wait / 1000)} seconds`;
  return new TrelloError(
    'rate_limited',
    `Trello is receiving too many requests and did not act on this one. Wait ${duration}, then try again.`,
    429,
  );
}

function unavailable(method: TrelloMethod, problem: string, status?: number): TrelloError {
  const advice = method === 'GET' ? 'Try again later.' : CHECK_FIRST;
  return new TrelloError('unavailable', `${problem} ${advice}`, status);
}
