import type { TrelloClient } from '../trello/client.js';
import { TrelloError } from '../trello/errors.js';
import { path } from '../trello/path.js';
import { quote } from '../trello/text.js';

export interface List {
  id: string;
  name: string;
  closed: boolean;
  idBoard: string;
}

export interface OpenList extends List {
  board: { name: string };
}

export function readList(trello: TrelloClient, id: string): Promise<List> {
  return trello.request('GET', path`/lists/${id}`, { query: { fields: 'name,closed,idBoard' } });
}

/**
 * Reads a list that is about to receive cards, and its board: two requests.
 *
 * @throws {TrelloError} When cards would not show there. Trello would accept them.
 */
export async function readOpenList(trello: TrelloClient, id: string): Promise<OpenList> {
  const list = await readList(trello, id);
  if (list.closed) throw hidden(`the list ${quote(list.name)} is archived`);
  return { ...list, board: await readOpenBoard(trello, list) };
}

/** @throws {TrelloError} When the board of the list is closed, which hides all its lists. */
export async function readOpenBoard(trello: TrelloClient, list: List): Promise<{ name: string }> {
  const board = await trello.request<{ name: string; closed: boolean }>(
    'GET',
    path`/boards/${list.idBoard}`,
    { query: { fields: 'name,closed' } },
  );
  if (board.closed)
    throw hidden(`the board ${quote(board.name)} of the list ${quote(list.name)} is closed`);
  return board;
}

function hidden(reason: string): TrelloError {
  return new TrelloError(
    'invalid_input',
    `Nothing was changed: ${reason}, so cards do not show there. Restore it first.`,
  );
}

/**
 * What to add about a copy that may be archived, as its original is.
 *
 * @param copy What Trello answered, which may leave this out.
 */
export function describeArchivedCopy(
  original: { closed: boolean },
  copy: { closed?: boolean },
): string {
  if (copy.closed) return ' The copy is archived: use restore to show it.';
  return original.closed && copy.closed === undefined
    ? ' The original is archived, and Trello did not say whether the copy is too.'
    : '';
}
