import { describe, expect, it } from 'vitest';
import { TrelloError } from '../../../src/trello/errors.js';
import { parseId } from '../../../src/trello/ids.js';

const WORKSPACE = '5abbe4b7ddc1b351ef961400';
const ID = '5abbe4b7ddc1b351ef961414';
const CARD = '5abbe4b7ddc1b351ef961428';

function failure(run: () => unknown): TrelloError {
  try {
    run();
  } catch (error) {
    if (error instanceof TrelloError) return error;
    throw error;
  }
  throw new Error('Expected a TrelloError, but nothing was thrown');
}

describe('parseId with an ARI from the official connector', () => {
  it.each([
    ['action', `ari:cloud:trello::action/${ID}`],
    ['attachment', `ari:cloud:trello::attachment/card/workspace/${WORKSPACE}/${CARD}/${ID}`],
    ['board', `ari:cloud:trello::board/workspace/${WORKSPACE}/${ID}`],
    ['card', `ari:cloud:trello::card/workspace/${WORKSPACE}/${ID}`],
    ['checkItem', `ari:cloud:trello::check-item/workspace/${WORKSPACE}/${ID}`],
    ['checklist', `ari:cloud:trello::checklist/workspace/${WORKSPACE}/${ID}`],
    ['customField', `ari:cloud:trello::customField/workspace/${WORKSPACE}/${ID}`],
    ['label', `ari:cloud:trello::label/workspace/${WORKSPACE}/${ID}`],
    ['list', `ari:cloud:trello::list/workspace/${WORKSPACE}/${ID}`],
    ['member', `ari:cloud:trello::user/${ID}`],
  ] as const)('reads the ID of a %s', (kind, ari) => {
    expect(parseId(kind, ari)).toBe(ID);
  });

  it('names both types when the ARI is for something else', () => {
    const error = failure(() =>
      parseId('card', `ari:cloud:trello::board/workspace/${WORKSPACE}/${ID}`),
    );

    expect(error.kind).toBe('invalid_input');
    expect(error.message).toContain('Expected a card');
    expect(error.message).toContain('board');
  });

  it.each([
    `ari:cloud:trello::card/workspace/${WORKSPACE}`,
    `ari:cloud:trello::card/workspace/${WORKSPACE}/`,
    `ari:cloud:trello::card/board/${WORKSPACE}/${ID}`,
    `ari:cloud:trello::card/card/workspace/${WORKSPACE}/${CARD}/${ID}`,
  ])('does not mistake another ID for the card ID in %s', (ari) => {
    expect(failure(() => parseId('card', ari)).kind).toBe('invalid_input');
  });

  it.each([
    `ari:cloud:trello::attachment/workspace/${WORKSPACE}/${CARD}/${ID}`,
    `ari:cloud:trello::attachment/card/workspace/${WORKSPACE}/${ID}`,
    `ari:cloud:trello::attachment/card/workspace/${WORKSPACE}/${CARD}/`,
    `ari:cloud:trello::attachment/card/workspace/${WORKSPACE}/${CARD}/${ID}/..`,
  ])('does not mistake another ID for the attachment ID in %s', (ari) => {
    expect(failure(() => parseId('attachment', ari)).kind).toBe('invalid_input');
  });

  it('names the kind of an attachment ARI given for a card', () => {
    const ari = `ari:cloud:trello::attachment/card/workspace/${WORKSPACE}/${CARD}/${ID}`;

    expect(failure(() => parseId('card', ari)).message).toContain('is an attachment');
  });

  it('rejects an ARI from another Atlassian product', () => {
    expect(failure(() => parseId('card', `ari:cloud:jira::card/${ID}`)).kind).toBe('invalid_input');
  });
});

describe('parseId with a raw ID', () => {
  it('accepts 24 hexadecimal characters', () => {
    expect(parseId('list', ID)).toBe(ID);
  });

  it('ignores surrounding spaces', () => {
    expect(parseId('card', `  ${ID}\n`)).toBe(ID);
  });

  it('returns lowercase, so that two spellings of one ID compare equal', () => {
    expect(parseId('card', ID.toUpperCase())).toBe(ID);
  });
});

describe('parseId with a URL or a short link', () => {
  it.each([
    ['card', 'https://trello.com/c/H0TZyzbK'],
    ['card', 'https://trello.com/c/H0TZyzbK/4-%F0%9F%91%8B-what-why-how'],
    ['card', 'https://trello.com/c/H0TZyzbK/4-what?filter=x#comment-1'],
    ['card', 'http://www.trello.com/c/H0TZyzbK/'],
    ['card', 'trello.com/c/H0TZyzbK'],
    ['board', 'https://trello.com/b/H0TZyzbK/my-board'],
    ['card', 'H0TZyzbK'],
    ['board', 'H0TZyzbK'],
  ] as const)('reads the short link of a %s from %s', (kind, input) => {
    expect(parseId(kind, input)).toBe('H0TZyzbK');
  });

  it('names both types when the URL is for something else', () => {
    const error = failure(() => parseId('card', 'https://trello.com/b/H0TZyzbK/my-board'));

    expect(error.message).toContain('Expected a card');
    expect(error.message).toContain('board');
  });

  it('rejects a short link where Trello has none', () => {
    expect(failure(() => parseId('list', 'H0TZyzbK')).kind).toBe('invalid_input');
  });
});

describe('parseId with a hostile or malformed value', () => {
  it.each([
    '',
    '   ',
    '.',
    '..',
    '../members/me',
    `${ID}/../../members/me`,
    `${ID}/actions`,
    `${ID}?fields=all`,
    `${ID}#x`,
    `${ID}%2F..%2Fmembers`,
    '%2e%2e',
    `${ID}\\..`,
    `${ID}\n${ID}`,
    `${ID}\u0000`,
    `${ID}0`,
    ID.slice(1),
    'H0TZyzb/',
    'H0TZyzb?',
    'H0TZyzb\u212a',
    'https://trello.com/c/../b/H0TZyzbK',
    'https://trello.com/c/H0TZyzbK%2F..',
    'https://trello.com/c/H0TZyzbKK',
    'https://trello.com.evil.example/c/H0TZyzbK',
    'https://trello.com@evil.example/c/H0TZyzbK',
    'https://evil.example/https://trello.com/c/H0TZyzbK',
    'javascript:alert(1)',
    `ari:cloud:trello::card/workspace/${WORKSPACE}/..`,
    `ari:cloud:trello::card/workspace/${WORKSPACE}/${ID}/..`,
    `ari:cloud:trello::card/workspace/${WORKSPACE}/${ID}?x=1`,
    `ari:cloud:trello::card/workspace/${WORKSPACE}/H0TZyzbK`,
    `ari:cloud:trello::constructor/${ID}`,
    'ari:cloud:trello::card',
  ])('rejects %j', (input) => {
    expect(failure(() => parseId('card', input)).kind).toBe('invalid_input');
  });

  it('says what is accepted, and quotes only the start of a long value', () => {
    const { message } = failure(() => parseId('card', 'x'.repeat(5000)));

    expect(message).toContain('ARI');
    expect(message).toContain('URL');
    expect(message.length).toBeLessThan(400);
  });
});
