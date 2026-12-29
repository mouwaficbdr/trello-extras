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

test.each([undefined, 'false', '1', 'TRUE', ' true', 'true '])(
  'gives a client that refuses to delete for ALLOW_DELETES=%j',
  async (value) => {
    const { trello } = loadOptions({ ...credentials, ALLOW_DELETES: value }, { maxRequests: 0 });

    await expect(trello.request('DELETE', '/cards/abc')).rejects.toThrow('ALLOW_DELETES');
  },
);

test('gives a client that can delete for ALLOW_DELETES=true', async () => {
  const { trello } = loadOptions({ ...credentials, ALLOW_DELETES: 'true' }, { maxRequests: 0 });

  // Past the refusal, and stopped by the limit.
  await expect(trello.request('DELETE', '/cards/abc')).rejects.toThrow('Not sent');
});
