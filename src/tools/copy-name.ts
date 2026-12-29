import * as z from 'zod';
import { TrelloError } from '../trello/errors.js';

/**
 * Trello takes the name of a copied list or board in the address, and refuses
 * an address over about 8,000 characters. One character can take nine there.
 */
const MAX_NAME = 800;
const MAX_ENCODED = 9 * MAX_NAME;

export const copyNameInput = z
  .string()
  .min(1)
  .max(MAX_NAME)
  .optional()
  .describe('The name of the copy. By default, the same name.');

/** @throws {TrelloError} When the copy cannot have the name of the original. */
export function nameOfCopy(asked: string | undefined, original: string): string {
  const name = asked ?? original;
  if (new URLSearchParams({ name }).toString().length <= 'name='.length + MAX_ENCODED) return name;
  throw new TrelloError(
    'invalid_input',
    `Nothing was copied: the name of the original is too long for a copy. Give a name of at most ${MAX_NAME} characters.`,
  );
}
