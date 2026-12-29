import { expect, test } from 'vitest';
import { loadOptions } from '../../src/config.js';

test('keeps deletions off when ALLOW_DELETES is missing', () => {
  expect(loadOptions({}).allowDeletes).toBe(false);
});

test('turns deletions on for ALLOW_DELETES=true', () => {
  expect(loadOptions({ ALLOW_DELETES: 'true' }).allowDeletes).toBe(true);
});

test.each(['', 'false', '0', '1', 'yes', 'TRUE'])(
  'keeps deletions off for ALLOW_DELETES=%j',
  (value) => {
    expect(loadOptions({ ALLOW_DELETES: value }).allowDeletes).toBe(false);
  },
);
