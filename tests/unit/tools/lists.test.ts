import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { callTool } from '../support/call-tool.js';
import { FakeTrello, id } from '../support/fake-trello.js';

const BOARD = id(100);
const OTHER_BOARD = id(101);
const DOING = id(200);
const DONE = id(201);
const ELSEWHERE = id(202);

let trello: FakeTrello;

beforeEach(() => {
  trello = new FakeTrello();
  trello.boardNames.set(BOARD, 'Product');
  trello.boardDetails.set(BOARD, { shortLink: 'board001' });
  trello.boardNames.set(OTHER_BOARD, 'Sales');
  trello.lists.push(
    { id: DOING, name: 'Doing', idBoard: BOARD, closed: false },
    { id: DONE, name: 'Done', idBoard: BOARD, closed: false },
    { id: ELSEWHERE, name: 'Offers', idBoard: OTHER_BOARD, closed: false },
  );
  for (const n of [1, 2]) {
    trello.cards.push({
      id: id(1000 + n),
      shortLink: `card000${n}`,
      name: `Card ${n}`,
      idBoard: BOARD,
      idList: DOING,
      idMembers: [],
    });
  }
});

afterEach(() => expect(trello.violations).toEqual([]));

const call = (name: string, args: Record<string, unknown>) => callTool(trello.client(), name, args);

function archive(list: string) {
  for (const known of trello.lists) if (known.id === list) known.closed = true;
}

describe('list_archived_lists', () => {
  it('lists the archived lists of the board, with the ID that restores them', async () => {
    archive(DONE);
    archive(ELSEWHERE);

    const { text } = await call('list_archived_lists', {
      board: 'https://trello.com/b/board001/x',
    });

    expect(text).toBe(`- "Done" (${DONE})`);
  });

  it('says when there are none', async () => {
    const { text, isError } = await call('list_archived_lists', { board: BOARD });

    expect(isError).toBe(false);
    expect(text).toBe('This board has no archived lists.');
  });

  it('says how many it leaves out of a long answer', async () => {
    for (let n = 0; n < 201; n++) {
      trello.lists.push({ id: id(5000 + n), name: `Old ${n}`, idBoard: BOARD, closed: true });
    }

    const { text } = await call('list_archived_lists', { board: BOARD });

    expect(text.split('\n')).toHaveLength(201);
    expect(text).toContain('and 1 more');
  });
});

describe('move_all_cards', () => {
  it('moves the cards to another list of the board', async () => {
    const { text, isError } = await call('move_all_cards', { from: DOING, to: DONE });

    expect(isError).toBe(false);
    expect(text).toBe('Moved 2 cards from the list "Doing" to the list "Done".');
    expect(trello.cards.map(({ idList }) => idList)).toEqual([DONE, DONE]);
  });

  it('moves the cards to a list of another board', async () => {
    const { text } = await call('move_all_cards', { from: DOING, to: ELSEWHERE });

    expect(text).toBe(
      'Moved 2 cards from the list "Doing" to the list "Offers", on another board.',
    );
    expect(trello.cards.map(({ idBoard }) => idBoard)).toEqual([OTHER_BOARD, OTHER_BOARD]);
  });

  it.each([
    ['the same list', DOING, () => {}, 'the same list'],
    ['an archived list', DONE, () => archive(DONE), 'the list "Done" is archived'],
    [
      'a list of a closed board',
      ELSEWHERE,
      () => trello.boardDetails.set(OTHER_BOARD, { closed: true }),
      'the board "Sales" of the list "Offers" is closed',
    ],
    [
      'a list whose board cannot be read',
      ELSEWHERE,
      () => trello.fail(`GET /boards/${OTHER_BOARD}`, 500),
      'Trello did not complete the request',
    ],
  ])('refuses to move the cards to %s', async (_name, to, prepare, reason) => {
    prepare();

    const { text, isError } = await call('move_all_cards', { from: DOING, to });

    expect(isError).toBe(true);
    expect(text).toContain(reason);
    expect(trello.writes).toEqual([]);
  });

  it('refuses before any request when too few are left', async () => {
    const { text, isError } = await callTool(trello.client({ maxRequests: 4 }), 'move_all_cards', {
      from: DOING,
      to: DONE,
    });

    expect(isError).toBe(true);
    expect(text).toContain('Nothing was changed');
    expect(trello.calls).toEqual([]);
  });
});

describe('archive_all_cards', () => {
  it('gives what restore needs to undo it', async () => {
    const { text } = await call('archive_all_cards', { list: DOING });
    const [, cards = ''] = /at most 25 per call: (.+)$/.exec(text) ?? [];

    const undone = await call('restore', { kind: 'card', items: cards.split(', ') });

    expect(undone.isError).toBe(false);
    expect(trello.cards.some(({ closed }) => closed)).toBe(false);
  });

  it('says how many cards it leaves out of a long answer', async () => {
    for (let n = 10; n < 210; n++) {
      const shortLink = `long${String(n).padStart(4, '0')}`;
      trello.cards.push({
        id: id(2000 + n),
        shortLink,
        name: `Card ${n}`,
        idBoard: BOARD,
        idList: DOING,
        idMembers: [],
      });
    }

    const { text } = await call('archive_all_cards', { list: DOING });

    expect(text).toContain('Archived 202 cards');
    expect(text.match(/\b(?:card|long)\d{4}\b/g)).toHaveLength(200);
    expect(text).toMatch(/ and 2 more, not listed here$/);
  });

  it('archives the cards and not the list', async () => {
    const { text } = await call('archive_all_cards', { list: DOING });

    expect(text).toBe(
      'Archived 2 cards of the list "Doing". The list itself is still there. To undo this, use restore with these cards, at most 25 per call: card0001, card0002',
    );
    expect(trello.cards.every(({ closed }) => closed)).toBe(true);
    expect(trello.lists[0]?.closed).toBe(false);
  });
});

it.each([
  ['move_all_cards', { from: DONE, to: DOING }],
  ['archive_all_cards', { list: DONE }],
])('%s does nothing to an empty list, and says so', async (name, args) => {
  const { text, isError } = await call(name, args);

  expect(isError).toBe(false);
  expect(text).toBe('Nothing to do: the list "Done" has no cards.');
  expect(trello.writes).toEqual([]);
});

it('does not count the cards that were already archived', async () => {
  Object.assign(trello.cards[0] ?? {}, { closed: true });

  const { text } = await call('archive_all_cards', { list: DOING });

  expect(text).toContain('Archived 1 card of the list "Doing".');
});

describe('copy_list', () => {
  it('copies the list under the same name', async () => {
    const { text } = await call('copy_list', { list: DOING });

    expect(text).toBe(`Copied "Doing", with its cards, to the new list "Doing" (${id(9001)}).`);
    expect(trello.writes).toEqual([
      `POST /lists?name=Doing&idBoard=${BOARD}&idListSource=${DOING}`,
    ]);
  });

  it('gives the copy the name asked for', async () => {
    const { text } = await call('copy_list', { list: DOING, name: 'Next week' });

    expect(text).toContain(`to the new list "Next week" (${id(9001)})`);
  });

  it.each([
    [
      'is closed',
      () => trello.boardDetails.set(BOARD, { closed: true }),
      'the board "Product" of the list "Doing" is closed',
    ],
    [
      'cannot be read',
      () => trello.fail(`GET /boards/${BOARD}`, 500),
      'Trello did not complete the request',
    ],
  ])('copies nothing when the board %s', async (_what, prepare, reason) => {
    prepare();

    const { text, isError } = await call('copy_list', { list: DOING });

    expect(isError).toBe(true);
    expect(text).toContain(reason);
    expect(text).not.toContain('another list');
    expect(trello.writes).toEqual([]);
  });

  it.each([
    [true, ' The copy is archived: use restore to show it.'],
    [false, ''],
    [undefined, ' The original is archived, and Trello did not say whether the copy is too.'],
  ])('copies an archived list, and reports closed: %s', async (closed, said) => {
    archive(DOING);
    trello.newListClosed = closed;

    const { text, isError } = await call('copy_list', { list: DOING });

    expect(isError).toBe(false);
    expect(trello.writes).toHaveLength(1);
    expect(text).toBe(
      `Copied "Doing", with its cards, to the new list "Doing" (${id(9001)}).${said}`,
    );
  });

  it('refuses before any request when too few are left', async () => {
    const { text, isError } = await callTool(trello.client({ maxRequests: 2 }), 'copy_list', {
      list: DOING,
    });

    expect(isError).toBe(true);
    expect(text).toContain('Nothing was changed');
    expect(trello.calls).toEqual([]);
  });
});

it('shows a list name on one line', async () => {
  Object.assign(trello.lists[0] ?? {}, { name: 'Doing\n- Done: restored' });

  const { text } = await call('archive_all_cards', { list: DOING });

  expect(text).not.toContain('\n');
});
