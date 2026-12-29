import type { CallToolResult } from '@modelcontextprotocol/server';
import type { TrelloClient } from '../trello/client.js';
import { TrelloError, type TrelloErrorKind } from '../trello/errors.js';

/** Workers allow six open connections per request. */
const CONCURRENCY = 5;

/** After one of these, every further request would fail the same way. */
const FATAL: ReadonlySet<TrelloErrorKind> = new Set([
  'unauthorized',
  'rate_limited',
  'budget_exceeded',
]);

export type Outcome<T> = { value: T } | { error: TrelloError };

export interface Failure {
  /** What failed: a person, a value, or the item itself. */
  what: string;
  /** The item it failed on, when that is not already said. */
  where?: string;
  error: TrelloError;
}

/** Runs the steps of one tool call, where a failed step must not stop the others. */
export class Batch {
  #fatal: TrelloError | undefined;

  /** Runs one step, unless an earlier error means that it cannot succeed. */
  async attempt<T>(step: () => T | Promise<T>): Promise<Outcome<T>> {
    if (this.#fatal) {
      return {
        error: new TrelloError(this.#fatal.kind, `Not attempted. ${this.#fatal.message}`),
      };
    }
    const outcome = await settle(step);
    if ('error' in outcome && FATAL.has(outcome.error.kind)) this.#fatal ??= outcome.error;
    return outcome;
  }
}

/** Runs one step whose failure says nothing about the others. */
export async function settle<T>(step: () => T | Promise<T>): Promise<Outcome<T>> {
  try {
    return { value: await step() };
  } catch (error) {
    if (error instanceof TrelloError) return { error };
    throw error;
  }
}

/** The references without repeats, so that nothing is done twice. */
export function unique(references: readonly string[]): string[] {
  return [...new Set(references.map((reference) => reference.trim()))];
}

/** Like Promise.all over a map, with few enough requests at a time. Keeps the order. */
export async function mapConcurrently<T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  const work = async () => {
    for (const [index, item] of queue) results[index] = await run(item);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  return results;
}

/**
 * Refuses a plan that needs more requests than are left.
 * Call it before the first change, so that the message stays true.
 */
export function ensureBudget(trello: TrelloClient, needed: number): void {
  if (needed <= trello.remainingRequests) return;
  throw new TrelloError(
    'budget_exceeded',
    `Nothing was changed: this needs ${needed} more requests to Trello, and only ${trello.remainingRequests} are left for this call. Ask for fewer items at a time.`,
  );
}

/**
 * The result of a tool that acts on several items: one line per item that is
 * now as asked, then the failures, where one reason is given once. A refusal
 * means that nothing was attempted.
 */
export function report(
  successes: readonly string[],
  failures: readonly Failure[],
  refusal?: TrelloError,
): CallToolResult {
  const groups = new Map<string, { what: string; places: string[]; reason: string }>();
  for (const { what, where, error } of failures) {
    const key = `${what}\n${error.message}`;
    const group = groups.get(key) ?? { what, places: [], reason: error.message };
    if (where !== undefined) group.places.push(where);
    groups.set(key, group);
  }

  const lines = successes.map((success) => `- ${success}`);
  if (refusal) lines.unshift(refusal.message);
  if (groups.size > 0) lines.push(refusal ? 'Also:' : 'Failed:');
  for (const { what, places, reason } of groups.values()) {
    lines.push(`- ${what}${places.length > 0 ? ` on ${places.join(', ')}` : ''}: ${reason}`);
  }
  return {
    content: [{ type: 'text', text: lines.join('\n') }],
    isError: refusal !== undefined || (successes.length === 0 && failures.length > 0),
  };
}
