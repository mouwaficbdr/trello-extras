import * as z from 'zod';
import type { TrelloClient } from '../trello/client.js';
import { parseId } from '../trello/ids.js';
import { path } from '../trello/path.js';
import { inline } from '../trello/text.js';
import { type Batch, type Failure, mapConcurrently } from './batch.js';

const reference = z.string().min(1).max(500);

export const cardInput = reference.describe('The card: its ARI, URL, short link or ID.');

/**
 * A list of cards. Workers Free allows 50 requests in one call, so the most
 * cards that a tool can take depends on how many requests it sends for each.
 */
export function cardsInput(most: number) {
  return z
    .array(reference)
    .min(1)
    .max(most)
    .describe('The cards: ARI, URL, short link or ID of each.');
}

/** For a tool that reads each card, then changes it. */
export const MAX_READ_AND_CHANGED = 24;

export interface CardSummary {
  id: string;
  name: string;
  shortUrl: string;
}

/** @param query Must ask for the name and shortUrl fields. */
export function readCard<T extends CardSummary>(
  trello: TrelloClient,
  reference: string,
  query: Record<string, string | boolean> = { fields: 'name,shortUrl' },
): Promise<T> {
  return trello.request<T>('GET', path`/cards/${parseId('card', reference)}`, { query });
}

export function labelOf(card: CardSummary): string {
  return `${inline(card.name)} (${card.shortUrl})`;
}

/**
 * Runs one request per card reference, which must answer with the card.
 * Two references may name one card, which is then returned once.
 */
export async function forEachCard<T extends CardSummary>(
  references: readonly string[],
  batch: Batch,
  failures: Failure[],
  request: (reference: string) => Promise<T>,
): Promise<T[]> {
  const cards = new Map<string, T>();
  const outcomes = await mapConcurrently(references, async (reference) => ({
    reference,
    outcome: await batch.attempt(() => request(reference)),
  }));
  for (const { reference, outcome } of outcomes) {
    if ('value' in outcome) cards.set(outcome.value.id, outcome.value);
    else failures.push({ what: `card ${JSON.stringify(reference)}`, error: outcome.error });
  }
  return [...cards.values()];
}
