// @vitest-environment node
// The wire as a caller has it: its members, and one post from the plan to its removal.
import { NO_ACCOUNT_FACTS, type WireAccount } from '@erp/posts';
import { expect, it } from 'vitest';
import { json, planOf, walk } from '../../posts/test/walk/run.ts';
import * as entry from '../src/index.ts';

const { google } = entry;
const PLACE: WireAccount = {
  externalId: 'locations/71',
  parentExternalId: 'accounts/72',
  facts: NO_ACCOUNT_FACTS,
};
const NAME = 'accounts/72/locations/71/localPosts/73';
const SEARCH = 'https://local.google.com/place?id=9';
const plan = planOf(PLACE.externalId, { account: PLACE });
const post = (state: string, more: object = {}) =>
  json(200, { name: NAME, state, summary: 'Hello', ...more });

it('has exactly these members, and the entry exports nothing else', () => {
  expect(Object.keys(entry)).toEqual(['google']);
  expect(Object.keys(google).sort()).toEqual(
    [
      'network',
      'hosts',
      'uploadHosts',
      'accounts',
      'readAccounts',
      'facts',
      'readFacts',
      'prepare',
      'readPrepare',
      'publish',
      'readPublish',
      'look',
      'readLook',
      'edit',
      'remove',
      'accountOf',
      'errorOf',
    ].sort(),
  );
  expect('comments' in google).toBe(false);
  expect('figures' in google).toBe(false);
});

it('names its network and its hosts, and is a plain object of plain functions', () => {
  expect(google.network).toBe('google_business');
  expect(google.hosts).toEqual([
    'mybusiness.googleapis.com',
    'mybusinessaccountmanagement.googleapis.com',
    'mybusinessbusinessinformation.googleapis.com',
  ]);
  expect(google.uploadHosts).toEqual([]);
  expect(Object.getPrototypeOf(google)).toBe(Object.prototype);
  // Taken out of the object, a member works all the same.
  const { publish, accountOf } = { ...google };
  const request = publish(plan, { kind: 'prepared' } as never, 'key');
  expect(accountOf(request)).toBe('locations/71');
});

it('publishes a post that is examined first, and finds it by its id', () => {
  const w = walk(google, plan, [
    post('PROCESSING'),
    post('PROCESSING'),
    post('LIVE', { searchUrl: SEARCH }),
  ]);
  expect(w.calls).toEqual([
    'POST /v4/accounts/72/locations/71/localPosts',
    'GET /v4/accounts/72/locations/71/localPosts/73',
    'GET /v4/accounts/72/locations/71/localPosts/73',
  ]);
  expect(w.published).toEqual({ state: 'accepted', externalId: NAME });
  expect(w.look).toEqual({ state: 'published', externalId: NAME, url: SEARCH });
});

it('sees after the first look that the post is not public yet', () => {
  const w = walk(google, plan, [post('PROCESSING'), post('PROCESSING')]);
  expect(w.look).toEqual({ state: 'not_yet' });
});

it('changes the post and takes it back, each for this place', () => {
  const sent = google.edit?.(PLACE, NAME, 'New words');
  if (sent === undefined) throw new Error('no edit');
  expect(google.accountOf(sent)).toBe('locations/71');
  expect(google.errorOf(post('PROCESSING', { summary: 'New words' }), sent)).toBeNull();
  expect(google.errorOf(post('LIVE'), sent)?.class).toBe('unclear');

  const taken = google.remove?.(PLACE, NAME);
  if (taken === undefined) throw new Error('no remove');
  expect(google.accountOf(taken)).toBe('locations/71');
  expect(google.errorOf(json(200, {}), taken)).toBeNull();
  expect(google.errorOf(post('LIVE'), taken)?.class).toBe('unclear');
  const again = json(404, { error: { code: 404, status: 'NOT_FOUND' } });
  expect(google.errorOf(again, taken)?.class).toBe('not_found');
});

const TOKEN = 'tok-zq9';

it('hands the step of a look to the request and to the reading', () => {
  const request = google.look(plan, { kind: 'prepared' } as never, TOKEN);
  expect(request.url).toContain(`pageToken=${TOKEN}`);
  const same = json(200, { localPosts: [], nextPageToken: TOKEN });
  const said = google.readLook(same, plan, { kind: 'prepared' } as never, TOKEN);
  expect(said.ok).toBe(false);
  const next = json(200, { localPosts: [], nextPageToken: 'other' });
  expect(google.readLook(next, plan, { kind: 'prepared' } as never, TOKEN).ok).toBe(true);
});

it('hands the page of the list of accounts to the request and to the reading', () => {
  const page = JSON.stringify({ open: [], places: null, accounts: TOKEN });
  expect(google.accounts(page).url).toContain(`pageToken=${TOKEN}`);
  const same = json(200, { accounts: [], nextPageToken: TOKEN });
  expect(google.readAccounts(same, page).ok).toBe(false);
  expect(google.readAccounts(same, null).ok).toBe(true);
});

it('is unclear, and never throws, when a plan has lost its account after a sending', () => {
  for (const lost of [{ ...plan, account: null as never }, null as never]) {
    const answered = google.readPublish(post('LIVE'), lost, { kind: 'prepared' } as never);
    expect(answered).toEqual({
      ok: false,
      error: { class: 'unclear', code: 'unreadable', retryAfterMs: null },
    });
  }
  const facts = google.readFacts?.(post('LIVE'), null as never);
  expect(facts?.ok).toBe(false);
});
