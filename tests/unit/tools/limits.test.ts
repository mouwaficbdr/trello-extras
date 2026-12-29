import { beforeEach, expect, test } from 'vitest';
import { callTool } from '../support/call-tool.js';
import { FakeTrello, id } from '../support/fake-trello.js';

/** What Workers Free allows in one call. */
const MAX_REQUESTS = 50;
const BOARD = id(100);
const ALICE = { id: id(2), fullName: 'Alice Martin', username: 'alicem' };

let trello: FakeTrello;

beforeEach(() => {
  trello = new FakeTrello();
  trello.boards.set(BOARD, [ALICE]);
  trello.boardNames.set(BOARD, 'Product');
  trello.checklists.push({ id: id(800), name: 'Release', idCard: id(1001) });
});

test.each([
  { tool: 'assign_members', most: 24, args: { members: ['alice'] }, on: [] },
  { tool: 'unassign_members', most: 24, args: { members: ['alice'] }, on: [ALICE.id] },
  { tool: 'copy_checklist', most: 24, args: { checklist: id(800) }, on: [] },
  { tool: 'set_card_dates', most: 50, args: { due: null }, on: [] },
])('$tool takes $most cards within the limit, and refuses more', async (example) => {
  const cards = Array.from({ length: example.most + 1 }, (_, n) => {
    const card = { id: id(1000 + n), shortLink: `card${1000 + n}`, name: `Card ${n}` };
    trello.cards.push({ ...card, idBoard: BOARD, idMembers: [...example.on] });
    return card.id;
  });
  const call = (count: number) =>
    callTool(trello.client({ maxRequests: MAX_REQUESTS }), example.tool, {
      ...example.args,
      cards: cards.slice(0, count),
    });

  const tooMany = await call(example.most + 1);
  expect(tooMany.isError).toBe(true);
  expect(trello.calls).toEqual([]);

  const { text, isError } = await call(example.most);
  expect(isError).toBe(false);
  expect(text.split('\n')).toHaveLength(example.most);
  expect(trello.writes).toHaveLength(example.most);
  expect(trello.violations).toEqual([]);
});
