import { expect, test } from 'vitest';
import { loadOptions } from '../../src/config.js';

const credentials = { TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' };

test('keeps deletions off when ALLOW_DELETES is missing', () => {
  expect(loadOptions(credentials).allowDeletes).toBe(false);
});

test('turns deletions on for ALLOW_DELETES=true', () => {
  expect(loadOptions({ ...credentials, ALLOW_DELETES: 'true' }).allowDeletes).toBe(true);
});

test.each(['', 'false', '0', '1', 'yes', 'TRUE'])(
  'keeps deletions off for ALLOW_DELETES=%j',
  (value) => {
    expect(loadOptions({ ...credentials, ALLOW_DELETES: value }).allowDeletes).toBe(false);
  },
);

test.each(['TRELLO_API_KEY', 'TRELLO_TOKEN'])('names %s when it is missing', (name) => {
  expect(() => loadOptions({ ...credentials, [name]: undefined })).toThrow(name);
});

test('passes the request limit of the host to the Trello client', () => {
  expect(loadOptions(credentials, { maxRequests: 50 }).trello.remainingRequests).toBe(50);
});

test('sets no request limit by default', () => {
  expect(loadOptions(credentials).trello.remainingRequests).toBe(Number.POSITIVE_INFINITY);
});
