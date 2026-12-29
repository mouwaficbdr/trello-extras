import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { callTool } from '../support/call-tool.js';
import { FakeTrello, id } from '../support/fake-trello.js';

const LIST = id(700);
const OTHER_LIST = id(701);
const BOARD = id(100);
const OTHER_BOARD = id(101);

let trello: FakeTrello;

beforeEach(() => {
  trello = new FakeTrello();
  trello.boardNames.set(BOARD, 'Product');
  trello.boardNames.set(OTHER_BOARD, 'Sales');
  trello.lists.push(
    { id: LIST, name: 'Doing', idBoard: BOARD, closed: false },
    { id: OTHER_LIST, name: 'Offers', idBoard: OTHER_BOARD, closed: false },
  );
});

afterEach(() => {
  expect(trello.violations).toEqual([]);
});

function addCard(n: number, name: string) {
  const card = {
    id: id(1000 + n),
    shortLink: `card000${n}`,
    name,
    idBoard: BOARD,
    idMembers: [],
    idList: LIST,
    start: '2027-01-01T12:00:00.000Z',
    due: '2027-01-02T12:00:00.000Z',
    dueComplete: true,
    cover: { color: 'red', idAttachment: null, idUploadedBackground: null },
    attachments: [
      {
        id: id(500),
        name: 'photo.png',
        url: 'https://trello.com/x',
        isUpload: true,
        bytes: 1,
        mimeType: null,
      },
    ],
  };
  trello.cards.push(card);
  return card;
}

const call = (name: string, args: Record<string, unknown>, maxRequests?: number) =>
  callTool(trello.client(maxRequests === undefined ? {} : { maxRequests }), name, args);

describe('set_card_dates', () => {
  it('sets the dates of several cards', async () => {
    const cards = [addCard(1, 'Login'), addCard(2, 'Search')];

    const { text, isError } = await call('set_card_dates', {
      cards: ['card0001', 'card0002'],
      start: '2027-03-01',
      due: '2027-03-05T17:00:00+01:00',
      due_complete: false,
    });

    expect(isError).toBe(false);
    for (const card of cards) {
      expect(card).toMatchObject({
        start: '2027-03-01T12:00:00.000Z',
        due: '2027-03-05T16:00:00.000Z',
        dueComplete: false,
      });
    }
    expect(text).toBe(
      [
        '- "Login" (https://trello.com/c/card0001): start 2027-03-01 12:00 UTC, due 2027-03-05 16:00 UTC, not complete',
        '- "Search" (https://trello.com/c/card0002): start 2027-03-01 12:00 UTC, due 2027-03-05 16:00 UTC, not complete',
      ].join('\n'),
    );
  });

  it('removes a date with null and leaves the rest alone', async () => {
    const card = addCard(1, 'Login');

    const { text } = await call('set_card_dates', { cards: ['card0001'], due: null });

    expect(trello.writes).toEqual(['PUT /cards/card0001?due=null']);
    expect(card).toMatchObject({ due: null, start: '2027-01-01T12:00:00.000Z' });
    expect(text).toBe('- "Login" (https://trello.com/c/card0001): no due date');
  });

  it('removes a date and sets the rest', async () => {
    const card = addCard(1, 'Login');

    const { isError } = await call('set_card_dates', {
      cards: ['card0001'],
      start: null,
      due: '2027-03-05T17:00:00+01:00',
      due_complete: false,
    });

    expect(isError).toBe(false);
    expect(card).toMatchObject({
      start: null,
      due: '2027-03-05T16:00:00.000Z',
      dueComplete: false,
    });
  });

  it.each([
    [{ start: null }, 'start', 'start 2027-01-01 12:00 UTC'],
    [{ due: '2027-03-05' }, 'due', 'due 2027-01-02 12:00 UTC'],
    [{ due_complete: false }, 'dueComplete', 'complete'],
  ] as const)('fails when Trello does not apply %j', async (dates, ignored, left) => {
    addCard(1, 'Login');
    trello.ignored.add(ignored);

    const { text, isError } = await call('set_card_dates', { cards: ['card0001'], ...dates });

    expect(isError).toBe(true);
    expect(text).toContain(`did not change this: ${left}`);
  });

  it('says what was applied and what was not', async () => {
    addCard(1, 'Login');
    trello.ignored.add('due');

    const { text, isError } = await call('set_card_dates', {
      cards: ['card0001'],
      start: '2027-03-01',
      due: null,
    });

    expect(isError).toBe(false);
    expect(text).toBe(
      '- "Login" (https://trello.com/c/card0001): start 2027-03-01 12:00 UTC; Trello did not change this: due 2027-01-02 12:00 UTC',
    );
  });

  it('refuses a call that changes nothing', async () => {
    addCard(1, 'Login');

    const { text, isError } = await call('set_card_dates', { cards: ['card0001'] });

    expect(isError).toBe(true);
    expect(text).toContain('start, due or due_complete');
    expect(trello.calls).toEqual([]);
  });

  it.each(['tomorrow', '2027-02-30', '2027-01-15T09:00:00'])('refuses the date %s', async (due) => {
    addCard(1, 'Login');

    expect((await call('set_card_dates', { cards: ['card0001'], due })).isError).toBe(true);
    expect(trello.calls).toEqual([]);
  });

  it('reports each card on its own', async () => {
    addCard(1, 'Login');

    const { text, isError } = await call('set_card_dates', {
      cards: ['card0001', 'card0009', 'nonsense'],
      due_complete: true,
    });

    expect(isError).toBe(false);
    expect(text).toContain('- "Login" (https://trello.com/c/card0001): complete');
    expect(text).toContain('- card "card0009": Trello did not find');
    expect(text).toContain('- card "nonsense": ');
  });

  it('shows a card given twice once', async () => {
    addCard(1, 'Login');

    const { text } = await call('set_card_dates', {
      cards: ['card0001', id(1001)],
      due_complete: true,
    });

    expect(text.split('\n')).toHaveLength(1);
  });

  it('changes nothing when the cards do not fit in the budget', async () => {
    const cards = [1, 2, 3].map((n) => addCard(n, `Card ${n}`).id);

    const { text, isError } = await call('set_card_dates', { cards, due: null }, 2);

    expect(isError).toBe(true);
    expect(text).toContain('Nothing was changed');
    expect(trello.calls).toEqual([]);
  });
});

describe('set_card_cover', () => {
  const set = (args: Record<string, unknown>) =>
    call('set_card_cover', { card: 'card0001', ...args });

  it('sets a color', async () => {
    const card = addCard(1, 'Login');

    const { text, isError } = await set({ color: 'sky' });

    expect(isError).toBe(false);
    expect(card.cover).toMatchObject({ color: 'sky', idAttachment: null });
    expect(text).toBe('"Login" (https://trello.com/c/card0001): the cover is now sky.');
  });

  it('uses an attachment of the card, by name', async () => {
    const card = addCard(1, 'Login');

    const { text, isError } = await set({ attachment: 'photo.png' });

    expect(isError).toBe(false);
    expect(card.cover).toMatchObject({ color: null, idAttachment: id(500) });
    expect(text).toContain('the cover is now "photo.png".');
  });

  it('removes the cover', async () => {
    const card = addCard(1, 'Login');

    const { text, isError } = await set({ color: 'none' });

    expect(isError).toBe(false);
    expect(card.cover).toEqual({ color: null, idAttachment: null, idUploadedBackground: null });
    expect(text).toContain('no cover');
  });

  it.each([{ color: 'none' }, { color: 'sky' }, { attachment: 'photo.png' }])(
    'fails when Trello leaves the cover as it was: %j',
    async (args) => {
      addCard(1, 'Login');
      trello.ignored.add('cover');

      const { text, isError } = await set(args);

      expect(isError).toBe(true);
      expect(text).toContain('did not change the cover');
    },
  );

  it('fails when another image stays on the cover', async () => {
    const card = addCard(1, 'Login');
    card.cover = { color: null, idAttachment: id(501), idUploadedBackground: null } as never;
    trello.ignored.add('cover');

    expect((await set({ attachment: 'photo.png' })).isError).toBe(true);
  });

  it.each([
    { idAttachment: id(501), idUploadedBackground: null },
    { idAttachment: null, idUploadedBackground: id(502) },
  ])('fails when a removed image stays on the cover: %j', async (image) => {
    const card = addCard(1, 'Login');
    card.cover = { color: null, ...image } as never;
    trello.ignored.add('cover');

    expect((await set({ color: 'none' })).isError).toBe(true);
  });

  it.each([{}, { color: 'sky', attachment: 'photo' }])('refuses %j', async (args) => {
    addCard(1, 'Login');

    const { text, isError } = await set(args);

    expect(isError).toBe(true);
    expect(text).toContain('either color or attachment');
    expect(trello.calls).toEqual([]);
  });

  it('does not take part of a name for the attachment', async () => {
    addCard(1, 'Login');

    const { text, isError } = await set({ attachment: 'photo' });

    expect(isError).toBe(true);
    expect(text).toContain(`"photo" matches none of: "photo.png" (${id(500)})`);
    expect(trello.writes).toEqual([]);
  });

  it('refuses an attachment that is not on the card', async () => {
    addCard(1, 'Login');

    const { text, isError } = await set({ attachment: 'logo' });

    expect(isError).toBe(true);
    expect(text).toContain('photo.png');
    expect(trello.writes).toEqual([]);
  });
});

describe('copy_card', () => {
  it('copies everything next to the original by default', async () => {
    addCard(1, 'Login');

    const { text, isError } = await call('copy_card', { card: 'card0001' });

    expect(isError).toBe(false);
    expect(trello.calls.at(-1)).toMatchObject({
      method: 'POST',
      path: '/cards',
      body: { idCardSource: id(1001), idList: LIST, name: 'Login', keepFromSource: 'all' },
    });
    expect(text).toBe(
      'Copied "Login" (https://trello.com/c/card0001) to "Login" (https://trello.com/c/copy0001), in the list "Doing" of the board "Product".',
    );
  });

  it('copies chosen parts to another list under another name', async () => {
    addCard(1, 'Login');

    const { text } = await call('copy_card', {
      card: 'card0001',
      list: `ari:cloud:trello::list/workspace/${id(9)}/${OTHER_LIST}`,
      name: 'Login, take two',
      keep: ['checklists', 'labels'],
      position: 'top',
    });

    expect(trello.calls.at(-1)?.body).toEqual({
      idCardSource: id(1001),
      idList: OTHER_LIST,
      name: 'Login, take two',
      keepFromSource: 'checklists,labels',
      pos: 'top',
    });
    expect(text).toContain('in the list "Offers" of the board "Sales".');
  });

  it.each([
    [
      'the list asked for is archived',
      { list: OTHER_LIST },
      () => Object.assign(trello.lists[1] ?? {}, { closed: true }),
      'the list "Offers" is archived',
    ],
    [
      'the board of the list asked for is closed',
      { list: OTHER_LIST },
      () => trello.boardDetails.set(OTHER_BOARD, { closed: true }),
      'the board "Sales" of the list "Offers" is closed',
    ],
    [
      'the list of the original is archived',
      {},
      () => Object.assign(trello.lists[0] ?? {}, { closed: true }),
      'the list "Doing" is archived',
    ],
    [
      'the board of the list cannot be read',
      { list: OTHER_LIST },
      () => trello.fail(`GET /boards/${OTHER_BOARD}`, 500),
      'Trello did not complete the request',
    ],
  ])('copies nothing when %s', async (_what, args, prepare, reason) => {
    addCard(1, 'Login');
    prepare();

    const { text, isError } = await call('copy_card', { card: 'card0001', ...args });

    expect(isError).toBe(true);
    expect(text).toContain(reason);
    expect(trello.writes).toEqual([]);
  });

  it('does not say that the copy is in the list when Trello puts it elsewhere', async () => {
    addCard(1, 'Login');
    trello.ignored.add('idList');

    const { text } = await call('copy_card', { card: 'card0001', list: OTHER_LIST });

    expect(text).toContain('did not confirm that it is in the list "Offers"');
  });

  it('says when the copy is archived', async () => {
    Object.assign(addCard(1, 'Login'), { closed: true });

    const { text } = await call('copy_card', { card: 'card0001' });

    expect(text).toContain('The copy is archived: use restore to show it.');
  });

  it.each([
    [true, true],
    [false, false],
  ])(
    'when Trello does not say if the copy is archived, original archived: %s, warns: %s',
    async (closed, warns) => {
      Object.assign(addCard(1, 'Login'), { closed });
      trello.unsaid.add('closed');

      const { text } = await call('copy_card', { card: 'card0001' });

      expect(text.includes('Trello did not say whether the copy is too')).toBe(warns);
    },
  );

  it('refuses before any request when too few are left', async () => {
    addCard(1, 'Login');

    const { text, isError } = await call('copy_card', { card: 'card0001' }, 3);

    expect(isError).toBe(true);
    expect(text).toContain('Nothing was changed');
    expect(trello.calls).toEqual([]);
  });

  it('copies a card with a very long name', async () => {
    addCard(1, 'é'.repeat(10_000));

    expect((await call('copy_card', { card: 'card0001' })).isError).toBe(false);
    expect(trello.cards.at(-1)?.name).toHaveLength(10_000);
  });

  it('refuses something that is not a list before any request', async () => {
    addCard(1, 'Login');

    expect((await call('copy_card', { card: 'card0001', list: 'Done' })).isError).toBe(true);
    expect(trello.calls).toEqual([]);
  });
});

describe('copy_checklist', () => {
  const SOURCE = { id: id(800), name: 'Release', idCard: id(1001) };
  const copies = () => trello.checklists.slice(1);

  beforeEach(() => {
    trello.checklists.push(SOURCE);
  });

  it('copies a checklist to several cards', async () => {
    const cards = [addCard(1, 'Login'), addCard(2, 'Search')];

    const { text, isError } = await call('copy_checklist', {
      checklist: SOURCE.id,
      cards: ['card0001', 'card0002'],
    });

    expect(isError).toBe(false);
    expect(copies()).toMatchObject(cards.map(({ id: idCard }) => ({ name: 'Release', idCard })));
    expect(text).toBe(
      [
        '- "Login" (https://trello.com/c/card0001): added the checklist "Release"',
        '- "Search" (https://trello.com/c/card0002): added the checklist "Release"',
      ].join('\n'),
    );
  });

  it('uses another name on request', async () => {
    addCard(1, 'Login');

    await call('copy_checklist', { checklist: SOURCE.id, cards: ['card0001'], name: 'v2' });

    expect(copies()).toMatchObject([{ name: 'v2' }]);
  });

  it('takes a very long name', async () => {
    addCard(1, 'Login');
    const name = 'é'.repeat(10_000);

    await call('copy_checklist', { checklist: SOURCE.id, cards: ['card0001'], name });

    expect(copies()).toMatchObject([{ name }]);
  });

  it('adds one copy to a card given twice', async () => {
    addCard(1, 'Login');

    await call('copy_checklist', { checklist: SOURCE.id, cards: ['card0001', id(1001)] });

    expect(copies()).toHaveLength(1);
  });

  it('reports each card on its own', async () => {
    addCard(1, 'Login');

    const { text, isError } = await call('copy_checklist', {
      checklist: SOURCE.id,
      cards: ['card0009', 'card0001'],
    });

    expect(isError).toBe(false);
    expect(copies()).toHaveLength(1);
    expect(text).toContain('- card "card0009": Trello did not find');
  });

  it('changes nothing when the checklist is not found', async () => {
    addCard(1, 'Login');

    const { isError } = await call('copy_checklist', { checklist: id(801), cards: ['card0001'] });

    expect(isError).toBe(true);
    expect(trello.writes).toEqual([]);
  });

  it('changes nothing when the cards do not fit in the budget', async () => {
    const cards = [1, 2, 3].map((n) => addCard(n, `Card ${n}`).id);

    const { text, isError } = await call('copy_checklist', { checklist: SOURCE.id, cards }, 6);

    expect(isError).toBe(true);
    expect(text).toContain('Nothing was changed');
    expect(trello.calls).toEqual([]);
  });
});
