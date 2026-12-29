export type TrelloErrorKind =
  /** The caller passed something that cannot be sent to Trello. */
  | 'invalid_input'
  /** Trello rejected the API key or the token. */
  | 'unauthorized'
  /** The credentials work, but do not allow this. */
  | 'forbidden'
  | 'not_found'
  /** Trello understood the request and refused it. */
  | 'rejected'
  | 'rate_limited'
  /** The request budget of this client is spent. */
  | 'budget_exceeded'
  /** Trello failed or could not be reached. */
  | 'unavailable';

/** An error whose message is safe to show: it says what to do and never holds a credential. */
export class TrelloError extends Error {
  override readonly name = 'TrelloError';
  readonly kind: TrelloErrorKind;
  /** The HTTP status, when Trello answered. */
  readonly status: number | undefined;

  constructor(kind: TrelloErrorKind, message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}
