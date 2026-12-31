// @vitest-environment node
// Every fixture has the form `fixtures.ts` reads, names a page of Google and the day it was read,
// asks Google only for names it knows, and holds invented values only. Folders and files added
// later are covered as they are. That each rule catches a wrong file is proven in `tools.test.ts`.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { SendResultsInput, SendResultsOutput } from '../src/wire.ts';
import {
  CONTEXT,
  fixtureFolders,
  fixtureProblems,
  fixturesOf,
  leadHookFixtures,
  rawFixturesOf,
} from './fixtures.ts';

describe('the fixtures', () => {
  it('are none for an operation without a folder', () => {
    expect(fixturesOf('noSuchOperation')).toEqual([]);
  });

  it('are read for the account and manager of the context', () => {
    expect([CONTEXT.accountId, CONTEXT.managerId]).toEqual(['1234567890', '9876543210']);
  });

  for (const folder of fixtureFolders()) {
    it(`of ${folder} are right`, () => {
      const files = rawFixturesOf(folder);
      expect(files.length, 'an empty folder').toBeGreaterThan(0);
      const problems = files.flatMap(({ file, raw }) =>
        fixtureProblems(file, raw).map((problem) => `${file}: ${problem}`),
      );
      expect(problems).toEqual([]);
    });
  }
});

describe('the fixtures of the notification', () => {
  const rawOf = (name: string): Record<string, unknown> =>
    rawFixturesOf('leadHook').find(({ file }) => file === `leadHook/${name}.json`)?.raw ?? {};
  const answer = rawOf('answer');
  const webhook = rawOf('build').webhook as Record<string, string>;

  it('set the key with the request of createLeadForm', () => {
    const [build] = fixturesOf('createLeadForm', 'build').filter(
      ({ file }) => file === 'createLeadForm/build.json',
    );
    expect(build?.request).toMatchObject({
      body: { operations: [{ create: { leadFormAsset: { deliveryMethods: [{ webhook }] } } }] },
    });
    expect(answer.key).toBe(webhook.googleSecret);
  });

  it('are read as bytes', () => {
    const read = leadHookFixtures();
    expect(read.length).toBe(rawFixturesOf('leadHook').length - 1);
    const large = read.find(({ file }) => file === 'leadHook/answer-large-form_id.json');
    expect(new TextDecoder().decode(large?.body)).toContain('"form_id":9007199254740993,');
  });

  const route = { routeKind: 'form', routeId: '666', leadIds: ['ExampleLeadId0001'] };
  it.each<[string, Record<string, unknown>, string]>([
    ['a body that is no text', { body: {} }, 'body is not the raw text'],
    ['no key', { key: undefined }, 'the fixture lacks key'],
    ['verify as a text', { verify: 'true' }, 'verify is not true or false'],
    ['leads that are no list', { leads: route }, 'leads is not a list or null'],
    ['a page as route', { leads: [{ ...route, routeKind: 'page' }] }, 'routeKind is not form'],
    ['a number as id', { leads: [{ ...route, routeId: 666 }] }, 'routeId is not a number as text'],
    ['a route without leads', { leads: [{ ...route, leadIds: [] }] }, 'leadIds are not texts'],
    ['a member more', { context: {} }, 'the fixture has the unknown member context'],
    ['a phone of somebody', { body: '{"v":"+1 212 555 1234"}' }, 'body holds a phone number'],
    ['an address of somebody', { body: '{"v":"m@example.org"}' }, 'body holds an e-mail address'],
  ])('have a problem with %s', (_label, change, problem) => {
    const changed = JSON.parse(JSON.stringify({ ...answer, ...change }));
    expect(fixtureProblems('leadHook/answer.json', answer)).toEqual([]);
    expect(fixtureProblems('leadHook/answer.json', changed)).toContain(problem);
  });

  it('have a problem with a member of the webhook that Google does not know', () => {
    const { page, read, confirmed, note } = answer;
    const build = { page, read, confirmed, note, webhook: { ...webhook } };
    expect(fixtureProblems('leadHook/build.json', build)).toEqual([]);
    build.webhook.secret = 'x';
    expect(fixtureProblems('leadHook/build.json', build)).toContain(
      'Google does not know operations[0].create.leadFormAsset.deliveryMethods[0].webhook.secret',
    );
  });
});

describe('the fixtures of sendResults', () => {
  const builds = fixturesOf('sendResults', 'build').map((fixture) => ({
    ...fixture,
    results: (fixture.input as SendResultsInput).results,
    text: JSON.stringify(fixture.request),
  }));
  const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

  it.each(builds)('$file sends no e-mail and no phone in the clear', ({ results, text }) => {
    expect(text).not.toContain('@');
    for (const { email, phone } of results) {
      if (email !== null) expect(text.toLowerCase()).not.toContain(email.trim().toLowerCase());
      if (phone !== null) expect(text.replace(/\D/g, '')).not.toContain(phone.replace(/\D/g, ''));
    }
  });

  it('hold the hashes of what Google wants hashed', () => {
    // The hashes were made with `sha256sum`; the values are the normalised ones.
    const known = [
      ...['john.smith@example.com', 'jane@example.com', 'jane.doe+roof@example.com'],
      ...['janedoe@gmail.com', 'janedoe@googlemail.com'],
      ...['+18005550199', '+12025550123', '+12025550145'],
    ].map(sha256);
    const sent = builds.flatMap(({ text }) =>
      [...text.matchAll(/"(?:emailAddress|phoneNumber)":"([^"]*)"/g)].map(([, hash]) => hash),
    );
    expect(new Set(sent)).toEqual(new Set(known));
    expect(sha256('john.smith@example.com')).toMatch(/^8e621e3d0368/);
    expect(sha256('+18005550199')).toMatch(/^78724165620b/);
  });

  const refused = fixturesOf('sendResults', 'answer').flatMap((answer) => {
    const file = answer.file.replace('/answer-', '/build-');
    const build = builds.find((candidate) => candidate.file === file);
    return build === undefined ? [] : [{ file, build, answer }];
  });

  it('refuse in each way of Q41.624, alone and with nothing left to send', () => {
    const codes = refused.flatMap(({ answer }) =>
      (answer.answer as { value: SendResultsOutput }).value.flatMap(({ error }) =>
        error === null ? [] : [error.code],
      ),
    );
    expect([...new Set(codes)].sort()).toEqual([
      'click_id_too_long',
      'currency_not_valid',
      'in_future',
      'key_too_long',
      'no_match_key',
      'not_supported',
      'too_old',
    ]);
    expect(refused.map(({ file }) => file)).toContain('sendResults/build-none-sent.json');
  });

  it.each(refused)('$file leaves out what is refused', ({ build, answer }) => {
    expect(answer.input).toEqual(build.input);
    const { value } = answer.answer as { value: SendResultsOutput };
    expect(value.map(({ key }) => key)).toEqual(build.results.map(({ key }) => key));
    const { events } = (build.request as { body: { events?: { transactionId: string }[] } }).body;
    expect((events ?? []).map(({ transactionId }) => transactionId)).toEqual(
      value.filter(({ error }) => error === null).map(({ key }) => key),
    );
  });
});
