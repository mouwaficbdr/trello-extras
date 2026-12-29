import { describe, expect, it } from 'vitest';
import { path } from '../../../src/trello/path.js';

describe('path', () => {
  it('inserts values as path segments', () => {
    expect(path`/cards/${'H0TZyzbK'}/idMembers/${'me'}`).toBe('/cards/H0TZyzbK/idMembers/me');
  });

  it('encodes every character that could change the route', () => {
    expect(path`/members/${'a/b?c#d%2F\\ e'}`).toBe('/members/a%2Fb%3Fc%23d%252F%5C%20e');
  });

  it.each(['', '.', '..'])('refuses the segment %j', (value) => {
    expect(() => path`/cards/${value}/actions`).toThrow('path segment');
  });

  it('refuses text that cannot be encoded', () => {
    expect(() => path`/cards/${'\ud800'}`).toThrow('path segment');
  });
});
