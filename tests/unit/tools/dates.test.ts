import { describe, expect, it } from 'vitest';
import { momentInput } from '../../../src/tools/dates.js';

describe('momentInput', () => {
  it.each([
    ['2027-01-15T09:00:00+01:00', '2027-01-15T08:00:00.000Z'],
    ['2027-01-15T09:00-05:30', '2027-01-15T14:30:00.000Z'],
    ['2027-01-15T09:00:00.000Z', '2027-01-15T09:00:00.000Z'],
    [' 2028-02-29 ', '2028-02-29T12:00:00.000Z'],
  ])('reads %s', (text, expected) => {
    expect(momentInput.parse(text)).toBe(expected);
  });

  it.each([
    'tomorrow',
    '',
    '2027-02-30',
    '2027-02-29T09:00Z',
    '2027-13-01',
    '2027-01-15T25:00Z',
    '2027-01-15T09:00',
    '2027-01-15 09:00Z',
    '15/01/2027',
    '1768467600000',
  ])('refuses %j and says what it expects', (text) => {
    const result = momentInput.safeParse(text);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('ISO 8601');
  });
});
