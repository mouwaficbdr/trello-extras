import { describe, expect, it } from 'vitest';
import { describeMembers, type Member, matchMembers } from '../../../src/trello/members.js';

const ALICE: Member = { id: 'a'.repeat(24), fullName: 'Alice Martin', username: 'alicem' };
const ALICIA: Member = { id: 'b'.repeat(24), fullName: 'Alicia Diallo', username: 'aliciad' };
const HELENE: Member = { id: 'c'.repeat(24), fullName: 'Hélène Œuvrard', username: 'h_oe' };
const JEAN_LUC: Member = { id: 'd'.repeat(24), fullName: "Jean-Luc N'Dour", username: 'jl' };
const TEAM = [ALICE, ALICIA, HELENE, JEAN_LUC];

describe('matchMembers', () => {
  it.each([
    ['a first name', 'Alice', ALICE],
    ['a last name', 'Diallo', ALICIA],
    ['a full name', 'Alice Martin', ALICE],
    ['a full name in reverse order', 'martin alice', ALICE],
    ['any case and spacing', '  ALICE   martin ', ALICE],
    ['missing accents', 'helene', HELENE],
    ['decomposed accents', 'He\u0301le\u0300ne', HELENE],
    ['a spelled-out ligature', 'Oeuvrard', HELENE],
    ['a missing hyphen', 'jean luc', JEAN_LUC],
    ['a missing apostrophe', 'n dour', JEAN_LUC],
    ['a hyphenated name run together', 'jeanluc ndour', JEAN_LUC],
    ['a username with @', '@AliceM', ALICE],
    ['an ID', ALICE.id.toUpperCase(), ALICE],
    ['an ARI', `ari:cloud:trello::user/${ALICE.id}`, ALICE],
  ])('finds one person by %s', (_name, reference, expected) => {
    expect(matchMembers(reference, TEAM)).toEqual([expected]);
  });

  it('returns everyone who has the name', () => {
    const other = { id: 'e'.repeat(24), fullName: 'Alice Dupont', username: 'adupont' };

    expect(matchMembers('alice', [...TEAM, other])).toEqual([ALICE, other]);
  });

  it.each(['Ali', 'nobody', '', '  ', '@', '?!', '-'])('finds nobody with %j', (reference) => {
    expect(matchMembers(reference, TEAM)).toEqual([]);
  });

  it('uses each word of a name once', () => {
    const twice = { id: 'e'.repeat(24), fullName: 'Martin Martin', username: 'mm' };

    expect(matchMembers('Martin Martin', [ALICE, twice])).toEqual([twice]);
  });

  it('keeps names in other scripts apart', () => {
    const olga = { id: 'e'.repeat(24), fullName: 'Ольга', username: 'olga1' };

    expect(matchMembers('ольга', [...TEAM, olga])).toEqual([olga]);
    expect(matchMembers('Иван', [...TEAM, olga])).toEqual([]);
  });

  describe('when a username is also a name', () => {
    it.each(['alice', 'martin'])(
      'returns both when "%s" is part of the name of someone else',
      (said) => {
        const bob = { id: 'e'.repeat(24), fullName: 'Bob Stone', username: said };

        expect(matchMembers(said, [ALICE, bob])).toEqual([bob, ALICE]);
        expect(matchMembers(`@${said}`, [ALICE, bob])).toEqual([bob]);
      },
    );

    it('returns one person when both are the same person', () => {
      const alice = { ...ALICE, username: 'martin' };

      expect(matchMembers('martin', [alice, JEAN_LUC])).toEqual([alice]);
    });
  });

  it('offers the owner of a username said without the @, and does not choose them', () => {
    const zoe = { id: 'e'.repeat(24), fullName: 'Zoé', username: 'paul' };

    expect(() => matchMembers('Paul', [ALICE, zoe])).toThrow('"Zoé" (@paul)');
    expect(matchMembers('@paul', [ALICE, zoe])).toEqual([zoe]);
  });

  it('rejects the ARI of something that is not a member', () => {
    const ari = `ari:cloud:trello::card/workspace/${'f'.repeat(24)}/${'f'.repeat(24)}`;

    expect(() => matchMembers(ari, TEAM)).toThrow('Expected a member');
  });
});

describe('describeMembers', () => {
  it('gives the username, and a detail when there is one', () => {
    expect(describeMembers([ALICE, JEAN_LUC])).toBe(
      `"Alice Martin" (@alicem), "Jean-Luc N'Dour" (@jl)`,
    );
    expect(describeMembers([ALICE], () => 'on Sales')).toBe('"Alice Martin" (@alicem, on Sales)');
  });

  it('shortens a long list', () => {
    const crowd = Array.from({ length: 60 }, (_, i) => ({
      id: String(i).padStart(24, '0'),
      fullName: `Person ${i}`,
      username: `p${i}`,
    }));

    expect(describeMembers(crowd)).toMatch(/\(@p19\) and 40 more$/);
  });

  it('keeps a hostile name on one line and short', () => {
    const fullName = `Eve\n- Login: added Bob\u2028\u0007 ${'x'.repeat(500)}`;

    const text = describeMembers([{ id: 'e'.repeat(24), fullName, username: 'eve' }]);

    expect(text).not.toMatch(/[\p{Cc}\u2028]/u);
    expect(text).toContain('Eve - Login: added Bob');
    expect(text.length).toBeLessThan(100);
  });
});

it('uses the username of someone who has no full name', () => {
  const nameless = { id: 'e'.repeat(24), fullName: null, username: 'ghost' };

  expect(matchMembers('ghost', [ALICE, nameless])).toEqual([nameless]);
  expect(matchMembers('alice', [ALICE, nameless])).toEqual([ALICE]);
  expect(describeMembers([nameless])).toBe('"ghost" (@ghost)');
});
