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
  const name = `the list ${quote(list.name)}`;
  if (list.closed) throw hidden(`${name} is archived`);
  const board = await trello.request<{ name: string; closed: boolean }>(
    'GET',
    path`/boards/${list.idBoard}`,
    { query: { fields: 'name,closed' } },
  );
  if (board.closed) throw hidden(`the board ${quote(board.name)} of ${name} is closed`);
  return { ...list, board };
}

function hidden(reason: string): TrelloError {
  return new TrelloError(
    'invalid_input',
    `Nothing was changed: ${reason}, so cards do not show there. Restore it first, or use another list.`,
  );
}
