import { afterEach, beforeEach, expect, it } from 'vitest';
import { callTool } from '../support/call-tool.js';
import { FakeTrello, id } from '../support/fake-trello.js';

const BOARD = id(100);
const LIST = id(200);

let trello: FakeTrello;

beforeEach(() => {
  trello = new FakeTrello();
  trello.boardNames.set(BOARD, 'Product');
  trello.boardDetails.set(BOARD, { shortLink: 'board001' });
  trello.lists.push({ id: LIST, name: 'Doing', idBoard: BOARD, closed: false });
});

afterEach(() => expect(trello.violations).toEqual([]));

function addCard(n: number, name: string, closed: boolean) {
  const card = {
    id: id(1000 + n),
    shortLink: `card000${n}`,
    name,
    idBoard: BOARD,
    idList: LIST,
    idMembers: [],
    closed,
  };
  trello.cards.push(card);
  return card;
}

const restore = (kind: string, items: string[], maxRequests = 50) =>
  callTool(trello.client({ maxRequests }), 'restore', { kind, items });

it('restores cards, and leaves alone those that are not archived', async () => {
  const login = addCard(1, 'Login', true);
  addCard(2, 'Search', false);

  const { text, isError } = await restore('card', [
    'https://trello.com/c/card0001/1-login',
    id(1002),
  ]);

  expect(isError).toBe(false);
  expect(login.closed).toBe(false);
  expect(text).toBe(
    [
      '- "Login" (https://trello.com/c/card0001): restored',
      '- "Search" (https://trello.com/c/card0002): was not archived',
    ].join('\n'),
  );
  expect(trello.writes).toEqual([`PUT /cards/${id(1001)}?closed=false`]);
});

it('restores a card once when it is given twice', async () => {
  addCard(1, 'Login', true);

  const { text } = await restore('card', ['card0001', id(1001)]);

  expect(text).toBe('- "Login" (https://trello.com/c/card0001): restored');
  expect(trello.writes).toHaveLength(1);
});

it.each([
  [
    'its list',
    () => Object.assign(trello.lists[0] ?? {}, { closed: true }),
    `its list "Doing" (${LIST}) is archived`,
  ],
  [
    'its board',
    () => trello.boardDetails.set(BOARD, { closed: true }),
    `its board "Product" (${BOARD}) is closed`,
  ],
])('says that a card stays hidden when %s is archived', async (_name, archive, reason) => {
  addCard(1, 'Login', true);
  archive();

  const { text } = await restore('card', ['card0001']);

  expect(text).toBe(
    `- "Login" (https://trello.com/c/card0001): restored, but still hidden because ${reason}`,
  );
});

it('restores a list', async () => {
  trello.lists.push({ id: id(201), name: 'Done', idBoard: BOARD, closed: true });

  const { text } = await restore('list', [id(201)]);

  expect(text).toBe('- "Done": restored');
  expect(trello.lists[1]?.closed).toBe(false);
});

it('says that a list stays hidden when its board is closed', async () => {
  trello.boardDetails.set(BOARD, { closed: true });
  trello.lists.push({ id: id(201), name: 'Done', idBoard: BOARD, closed: true });
  trello.lists.push({ id: id(202), name: 'Old', idBoard: BOARD, closed: true });

  const { text } = await restore('list', [id(201), id(202)]);

  const hidden = `restored, but still hidden because its board "Product" (${BOARD}) is closed`;
  expect(text).toBe(`- "Done": ${hidden}\n- "Old": ${hidden}`);
  expect(trello.calls.filter(({ path }) => path === `/boards/${BOARD}`)).toHaveLength(1);
});

it.each([
  ['no request is left', 2, () => {}],
  ['Trello fails', 50, () => trello.fail(`GET /boards/${BOARD}`, 500)],
])('says when the board of a list could not be checked because %s', async (_why, most, prepare) => {
  trello.boardDetails.set(BOARD, { closed: true });
  trello.lists.push({ id: id(201), name: 'Done', idBoard: BOARD, closed: true });
  prepare();

  const { text, isError } = await restore('list', [id(201)], most);

  expect(isError).toBe(false);
  expect(text).toBe('- "Done": restored, but whether its board is open could not be checked');
});

it('restores a board', async () => {
  trello.boardDetails.set(BOARD, { shortLink: 'board001', closed: true });

  const { text } = await restore('board', ['https://trello.com/b/board001/product']);

  expect(text).toBe('- "Product" (https://trello.com/b/board001): restored');
  expect(trello.boardDetails.get(BOARD)?.closed).toBe(false);
});

it('reports what fails without stopping the rest', async () => {
  addCard(1, 'Login', true);
  addCard(2, 'Search', true);
  trello.fail(`PUT /cards/${id(1001)}`, 403);

  const { text, isError } = await restore('card', ['card0001', 'card0002', 'missing1']);

  expect(isError).toBe(false);
  expect(text).toContain('- "Search" (https://trello.com/c/card0002): restored\nFailed:\n');
  expect(text).toContain('- "Login" (https://trello.com/c/card0001): Trello refused access.');
  expect(text).toContain('- card "missing1": Trello did not find this item.');
});

it('restores 25 cards within the 50 requests of a Worker, and refuses more', async () => {
  const items = Array.from({ length: 26 }, (_, n) => {
    const shortLink = `many${String(n).padStart(4, '0')}`;
    trello.cards.push({ ...addCard(1, 'Login', true), id: id(3000 + n), shortLink });
    return shortLink;
  });

  expect((await restore('card', items)).isError).toBe(true);
  expect(trello.calls).toEqual([]);

  const { text } = await restore('card', items.slice(0, 25));
  expect(text.match(/: restored/g)).toHaveLength(25);
});

it('refuses, before any change, more items than one call can restore', async () => {
  addCard(1, 'Login', true);
  addCard(2, 'Search', true);

  const { text, isError } = await restore('card', ['card0001', 'card0002'], 3);

  expect(isError).toBe(true);
  expect(text).toContain('Nothing was changed');
  expect(trello.calls).toEqual([]);
});
