import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { callTool } from '../support/call-tool.js';
import { FakeTrello, id } from '../support/fake-trello.js';

const BOARD = id(100);
const LIST = id(200);

let trello: FakeTrello;

beforeEach(() => {
  trello = new FakeTrello();
  trello.boardNames.set(BOARD, 'Product');
  trello.boardDetails.set(BOARD, { idOrganization: id(300) });
  trello.lists.push({ id: LIST, name: 'Doing', idBoard: BOARD, closed: false });
});

afterEach(() => expect(trello.violations).toEqual([]));

// Trello takes the name of these copies in the address, whose length is limited.
describe.each([
  { tool: 'copy_list', args: { list: LIST } },
  { tool: 'copy_board', args: { board: BOARD } },
])('the name of the copy that $tool makes', ({ tool, args }) => {
  const copy = (name?: string) =>
    callTool(trello.client(), tool, { ...args, ...(name !== undefined && { name }) });

  it('can have 800 characters in any script', async () => {
    const { isError } = await copy('\u4e2d'.repeat(800));

    expect(isError).toBe(false);
    expect(trello.writes).toHaveLength(1);
  });

  it('is refused before any request when it is longer', async () => {
    const { isError } = await copy('\u4e2d'.repeat(1_000));

    expect(isError).toBe(true);
    expect(trello.calls).toEqual([]);
  });

  it('must be given when that of the original is too long', async () => {
    const long = '\u4e2d'.repeat(1_000);
    trello.boardNames.set(BOARD, long);
    Object.assign(trello.lists[0] ?? {}, { name: long });

    const { text, isError } = await copy();

    expect(isError).toBe(true);
    expect(text).toContain('Give a name of at most 800 characters');
    expect(trello.writes).toEqual([]);
  });
});
