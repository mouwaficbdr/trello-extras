import { describe, expect, it } from 'vitest';
import { findByName } from '../../../src/trello/names.js';

const PRIORITY = { id: 'a'.repeat(24), name: 'Priority 🏔' };
const ESTIMATE = { id: 'b'.repeat(24), name: 'Estimated hours' };
const REAL = { id: 'c'.repeat(24), name: 'Real hours' };
const ETAT = { id: 'd'.repeat(24), name: 'État' };
const HOURS = { id: 'e'.repeat(24), name: 'Hours' };
const FIELDS = [PRIORITY, ESTIMATE, REAL, ETAT];

const find = (reference: string, items = FIELDS) =>
  findByName(reference, items, { kind: 'customField' });
const named = (names: string[]) => names.map((name, n) => ({ id: String(n).repeat(24), name }));

describe('findByName', () => {
  it.each([
    ['its exact name', 'Priority 🏔', PRIORITY],
    ['its name without the emoji', 'priority', PRIORITY],
    ['its name without the accents', 'etat', ETAT],
    ['part of its name', 'estimated', ESTIMATE],
    ['its words in another order', 'hours real', REAL],
    ['its ID', 'B'.repeat(24), ESTIMATE],
    [
      'its ARI',
      `ari:cloud:trello::customField/workspace/${'f'.repeat(24)}/${'c'.repeat(24)}`,
      REAL,
    ],
  ])('finds one by %s', (_form, reference, expected) => {
    expect(find(reference)).toBe(expected);
  });

  it('prefers the full name over a name that contains it', () => {
    expect(find('hours', [ESTIMATE, HOURS, REAL])).toBe(HOURS);
  });

  it('never guesses between several', () => {
    expect(() => find('hours')).toThrow(
      `"hours" matches several: "Estimated hours" (${ESTIMATE.id}), "Real hours" (${REAL.id}). Nothing was changed. Ask which one is meant, then use its ID.`,
    );
  });

  it('never guesses between two with the same name', () => {
    expect(() => find('priority', [PRIORITY, { ...PRIORITY, id: REAL.id }])).toThrow('several');
  });

  it.each([
    ['C++', ['C', 'C++', 'C#'], 'C++'],
    ['a+', ['A+', 'A', 'A-'], 'A+'],
    ['15', ['1.5', '15'], '15'],
    ['not  done', ['Done', 'Not done'], 'Not done'],
    ['sprint 12', ['Sprint-12', 'Sprint-1'], 'Sprint-12'],
    ['1,5', ['1.5', '15'], '1.5'],
  ])('finds %j among %j', (said, names, expected) => {
    expect(find(said, named(names)).name).toBe(expected);
  });

  it.each([
    ['-1', ['0', '1']],
    ['15', ['0.5', '1.5']],
    ['> 1 day', ['< 1 day', '> 1 week']],
    ['C++', ['C', 'Java']],
    ['5', ['0.5', '3']],
    ['👍 high', ['👎 high']],
  ])('does not take %j for one of %j', (said, names) => {
    expect(() => find(said, named(names))).toThrow('matches none of');
  });

  it.each([
    ['A+', ['A++', 'A', 'B']],
    ['A++', ['A+', 'A']],
    ['cheap $', ['Cheap $$', 'Fancy']],
    ['10/11', ['11/10', '12/10']],
    ['01/02/2027', ['02/01/2027']],
    ['1/2', ['1-2']],
    ['мой', ['мои']],
  ])('does not take %j for one of %j, whole or not', (said, names) => {
    expect(() => find(said, named(names))).toThrow('matches none of');
    expect(() => findByName(said, named(names), { whole: true })).toThrow('matches none of');
  });

  it.each([
    ['dev to qa', 'QA to dev'],
    ['1-2', '1/2'],
    ['a + b', 'A b'],
    ['$ 1 2', '$ 2 1'],
  ])('does not take %j for the whole name %j', (said, name) => {
    expect(() => findByName(said, named([name]), { whole: true })).toThrow('matches none of');
  });

  it.each([
    ['hours real', 'Real hours (h)'],
    ['$ cost', 'Cost in $ and €'],
    ['3 2027', 'Report 3, March 2027'],
    ['федор', 'Фёдор'],
  ])('finds %j in %j', (said, name) => {
    expect(find(said, named([name, 'Other'])).name).toBe(name);
  });

  it.each([
    ['jean luc', 'Jean-Luc'],
    ['jeanluc', 'Jean-Luc'],
    ['in progress', '🚧 In-progress!'],
    ['1/2 done', '1/2: done'],
  ])('takes %j for the whole name %j', (said, name) => {
    expect(findByName(said, named([name, 'Other']), { whole: true }).name).toBe(name);
  });

  it('takes part of a name only when that is allowed', () => {
    const states = named(['Not done', '🔴 Urgent']);
    const whole = (said: string) => findByName(said, states, { whole: true });

    expect(find('done', states).name).toBe('Not done');
    expect(() => whole('done')).toThrow('matches none of: "Not done" (');
    expect(whole('urgent').name).toBe('🔴 Urgent');
    expect(() => findByName('1 day', named(['< 1 day']), { whole: true })).toThrow('none of');
  });

  it.each(['🚫', '❌', '⛔', '⛔\ufe0f', '✖', '✖\ufe0f', '✗', '✘', '👎'])(
    'does not leave out %s from a whole name, because it reverses the meaning',
    (sign) => {
      const fields = named([`${sign} Approved`, 'Other']);
      const whole = (said: string) => findByName(said, fields, { whole: true });

      expect(() => whole('approved')).toThrow(`"${sign} Approved" (${fields[0]?.id})`);
      expect(whole(`${sign} approved`)).toBe(fields[0]);
      expect(whole(`approved ${sign.replace('\ufe0f', '')}`)).toBe(fields[0]);
    },
  );

  it('lists the choices when nothing matches', () => {
    expect(() => find('severity')).toThrow(
      `"severity" matches none of: "Priority 🏔" (${PRIORITY.id}), "Estimated hours" (${ESTIMATE.id}), "Real hours" (${REAL.id}), "État" (${ETAT.id}).`,
    );
  });

  it('gives the IDs, because names that are cut short can look the same', () => {
    const start = 'Quarterly review '.repeat(6);
    const files = [
      { id: 'd'.repeat(24), name: `${start}before.png` },
      { id: 'e'.repeat(24), name: `${start}after.png` },
    ];

    expect(() => findByName('after', files, { whole: true })).toThrow(`(${'e'.repeat(24)})`);
    expect(findByName('e'.repeat(24), files, { whole: true })).toBe(files[1]);
  });

  it('says when there is nothing to choose from', () => {
    expect(() => find('severity', [])).toThrow('there are none');
  });

  it('matches a name made only of symbols', () => {
    const fire = { id: 'f'.repeat(24), name: '🔥' };

    expect(find('🔥', [PRIORITY, fire])).toBe(fire);
    expect(() => find('👍', [PRIORITY, fire])).toThrow('none of');
  });

  it('keeps a long name on one line in messages', () => {
    const long = { id: 'f'.repeat(24), name: `x\ny${'z'.repeat(200)}` };

    const error = (() => {
      try {
        find('severity', [long]);
      } catch (reason) {
        return reason as Error;
      }
      return new Error('Expected a failure');
    })();

    expect(error.message).toContain('x y');
    expect(error.message.length).toBeLessThan(200);
  });
});
