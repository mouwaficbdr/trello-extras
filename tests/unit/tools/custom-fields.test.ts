import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { callTool } from '../support/call-tool.js';
import { type FakeCard, FakeTrello, id } from '../support/fake-trello.js';

const BOARD = id(100);
const TEXT = { id: id(201), type: 'text', name: 'Client' };
const NUMBER = { id: id(202), type: 'number', name: 'Estimated hours' };
const DATE = { id: id(203), type: 'date', name: 'Signed on' };
const CHECKBOX = { id: id(204), type: 'checkbox', name: 'Billed' };
const HIGH = { id: id(301), value: { text: 'High' } };
const LOW = { id: id(302), value: { text: 'Low' } };
const VERY_LOW = { id: id(303), value: { text: 'Very low' } };
const LIST = {
  id: id(205),
  type: 'list',
  name: 'Priority 🏔',
  options: [HIGH, LOW, VERY_LOW],
};

let trello: FakeTrello;
let card: FakeCard;

beforeEach(() => {
  trello = new FakeTrello();
  trello.boardNames.set(BOARD, 'Product');
  trello.customFields.set(BOARD, [TEXT, NUMBER, DATE, CHECKBOX, LIST]);
  card = { id: id(1001), shortLink: 'card0001', name: 'Login', idBoard: BOARD, idMembers: [] };
  trello.cards.push(card);
});

afterEach(() => {
  expect(trello.violations).toEqual([]);
});

const set = (field: string, value: unknown) =>
  callTool(trello.client(), 'set_custom_field', { card: 'card0001', field, value });

describe('set_custom_field', () => {
  it.each([
    ['a text', 'client', 'Acme', TEXT, { value: { text: 'Acme' } }, '"Acme"'],
    ['a number', 'estimated hours', 3.5, NUMBER, { value: { number: '3.5' } }, '3.5'],
    [
      'a number given as text',
      'estimated hours',
      ' 12 ',
      NUMBER,
      { value: { number: '12' } },
      '12',
    ],
    [
      'a long number without rounding it',
      'estimated hours',
      '12345678901234567890',
      NUMBER,
      { value: { number: '12345678901234567890' } },
      '12345678901234567890',
    ],
    [
      'a date with a time',
      'signed on',
      '2027-01-15T09:00:00+01:00',
      DATE,
      { value: { date: '2027-01-15T08:00:00.000Z' } },
      '2027-01-15 08:00 UTC',
    ],
    [
      'a date alone',
      'signed on',
      '2027-01-15',
      DATE,
      { value: { date: '2027-01-15T12:00:00.000Z' } },
      '2027-01-15 12:00 UTC',
    ],
    ['a checked box', 'billed', true, CHECKBOX, { value: { checked: 'true' } }, 'checked'],
    ['an option by name', 'priority', 'high', LIST, { idValue: HIGH.id }, '"High"'],
    ['an option by ID', LIST.id, LOW.id, LIST, { idValue: LOW.id }, '"Low"'],
    ['the option with that exact name', 'priority', 'low', LIST, { idValue: LOW.id }, '"Low"'],
  ])('sets %s', async (_what, field, value, { id: idField }, sent, shown) => {
    const { text, isError } = await set(field, value);

    expect(isError).toBe(false);
    expect(card.customFields?.[idField]).toEqual(sent);
    expect(text).toMatch(/^"Login" \(https:\/\/trello\.com\/c\/card0001\): .* is now /);
    expect(text).toContain(`is now ${shown}.`);
  });

  it.each([
    ['null clears any field', LIST, null, 'is now empty'],
    ['an empty text clears a text', TEXT, '', 'is now empty'],
    // Trello keeps a box checked when it is told "false".
    ['a box is unchecked by clearing it', CHECKBOX, false, 'is now unchecked'],
  ])('%s', async (_what, field, value, shown) => {
    card.customFields = { [field.id]: 'something' };

    const { text, isError } = await set(field.name, value);

    expect(isError).toBe(false);
    expect(trello.writes).toEqual([
      `PUT /cards/${card.id}/customField/${field.id}/item {"idValue":"","value":""}`,
    ]);
    expect(card.customFields?.[field.id]).toBeUndefined();
    expect(text).toContain(shown);
  });

  it.each([
    ['a word for a number', 'estimated hours', 'three', 'needs a number'],
    ['an empty text for a number', 'estimated hours', ' ', 'needs a number'],
    ['a hexadecimal number', 'estimated hours', '0x10', 'needs a number'],
    ['a number too large to write in full', 'estimated hours', 1e30, 'needs a number'],
    [
      'part of the name of an option',
      'priority',
      'very',
      `matches none of: "High" (${HIGH.id}), "Low" (${LOW.id}), "Very low" (${VERY_LOW.id})`,
    ],
    ['a yes for a number', 'estimated hours', true, 'needs a number'],
    ['a vague date', 'signed on', 'next Friday', 'needs a date'],
    ['a day that does not exist', 'signed on', '2027-02-30', 'needs a date'],
    ['a time without an offset', 'signed on', '2027-01-15T09:00:00', 'needs a date'],
    ['a number for a date', 'signed on', 2027, 'needs a date'],
    ['a word for a box', 'billed', 'maybe', 'needs true or false'],
    [
      'an unknown option',
      'priority',
      'urgent',
      `matches none of: "High" (${HIGH.id}), "Low" (${LOW.id}), "Very low" (${VERY_LOW.id})`,
    ],
    [
      'an unknown field',
      'severity',
      'x',
      `matches none of: "Client" (${TEXT.id}), "Estimated hours"`,
    ],
  ])('refuses %s', async (_what, field, value, reason) => {
    const { text, isError } = await set(field, value);

    expect(isError).toBe(true);
    expect(text).toContain(reason);
    expect(trello.writes).toEqual([]);
  });

  it('never guesses between two fields', async () => {
    trello.customFields.set(BOARD, [NUMBER, { ...NUMBER, id: id(206) }]);

    const { text, isError } = await set('estimated hours', 3);

    expect(isError).toBe(true);
    expect(text).toContain('matches several');
    expect(trello.writes).toEqual([]);
  });

  it('does not take part of a name for the field, even when only one is close', async () => {
    const opposite = { ...CHECKBOX, name: 'Not approved' };
    trello.customFields.set(BOARD, [opposite, TEXT]);

    const { text, isError } = await set('approved', true);

    expect(isError).toBe(true);
    expect(text).toContain(`"approved" matches none of: "Not approved" (${CHECKBOX.id}), "Client"`);
    expect(trello.writes).toEqual([]);
  });

  it('says when the board has no custom fields', async () => {
    trello.customFields.set(BOARD, []);

    const { text, isError } = await set('priority', 'high');

    expect(isError).toBe(true);
    expect(text).toContain('The board "Product" has no custom fields');
  });

  it('refuses a type of field that it does not know', async () => {
    trello.customFields.set(BOARD, [{ ...TEXT, type: 'hologram' }]);

    const { text, isError } = await set('client', 'Acme');

    expect(isError).toBe(true);
    expect(text).toContain('hologram');
    expect(trello.writes).toEqual([]);
  });

  it('reads fields described as in the API reference', async () => {
    const { name, options, ...rest } = LIST;
    trello.customFields.set(BOARD, [{ ...rest, display: { name, options } }]);

    expect((await set('priority', 'high')).isError).toBe(false);
    expect(card.customFields?.[LIST.id]).toEqual({ idValue: HIGH.id });
  });
});
