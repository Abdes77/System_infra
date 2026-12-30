// The two wires on the small Graph: the accounts, a plan for each form, and a fresh stage for `wireCases`.
import { NO_ACCOUNT_FACTS } from '../../../posts/src/limits.ts';
import type { PostForm } from '../../../posts/src/rules.ts';
import type { WireStage } from '../../../posts/src/stand-in/contract.ts';
import type { PretendedAccount } from '../../../posts/src/stand-in/index.ts';
import type { PostWire, SendMedia, SendPlan, WireAccount } from '../../../posts/src/wire.ts';
import { facebook, instagram } from '../../src/index.ts';
import { type FileName, mediaOf } from './files.ts';
import { Graph, type GraphOptions } from './graph.ts';

export const TOKEN = 'EAAKq8vLw2xNfTz4YcRj7DgPb3HsM';
/** The token of somebody else, who has a Page and an account of his own. */
export const STRANGER = 'EAAKt5mWn9uBrVk6ZaQe2JhXd4GyC';
export const SECRET = 'the-secret-of-the-app';
export const APP = '5001';
export const NOW = '2027-01-04T08:00:00.000Z';
export const PAGE = '3001';
export const ACCOUNT = '17841400000000001';
export const THEIRS = { facebook: '3009', instagram: '17841400000000009' } as const;

type Network = 'facebook' | 'instagram';
const page = (externalId: string, name: string, token = TOKEN): PretendedAccount => ({
  externalId,
  parentExternalId: null,
  name,
  token,
  facts: NO_ACCOUNT_FACTS,
});
/** Without `postedToday` Meta's answer about the day's limit would have no `quota_usage`. */
const joined = (one: PretendedAccount, parentExternalId: string): PretendedAccount => ({
  ...one,
  parentExternalId,
  facts: { ...NO_ACCOUNT_FACTS, perDay: 50, postedToday: 0 },
});
export const ACCOUNTS: Readonly<Record<Network, readonly PretendedAccount[]>> = {
  facebook: [
    page(PAGE, 'Example Plumbing'),
    page('3002', 'Example Roofing'),
    page('3003', 'Example Gardens'),
    page(THEIRS.facebook, 'Somebody Else', STRANGER),
  ],
  instagram: [
    joined(page(ACCOUNT, 'Example Plumbing'), PAGE),
    joined(page('17841400000000002', 'Example Roofing'), '3002'),
    joined(page('17841400000000003', 'Example Gardens'), '3003'),
    joined(page(THEIRS.instagram, 'Somebody Else', STRANGER), '3009'),
  ],
};
export const WIRES: Readonly<Record<Network, PostWire>> = { facebook, instagram };
export const FORMS: Readonly<Record<Network, readonly PostForm[]>> = {
  facebook: ['text', 'picture', 'pictures', 'video'],
  instagram: ['picture', 'pictures', 'video'],
};

const FILES: Readonly<Record<PostForm, readonly (readonly [FileName, string])[]>> = {
  text: [],
  picture: [['boat', 'A boat']],
  pictures: [
    ['boat', 'A boat'],
    ['mast', 'Its mast'],
    ['harbour', 'The "harbour" & the sea'],
  ],
  video: [['tour', '']],
};
/** The files of a form, all with the mark for AI or none. */
export const filesOf = (form: PostForm, ai = false): SendMedia[] =>
  FILES[form].map(([name, alt]) => mediaOf(name, alt, ai));

/** A post this network takes. Every plan has our app's id, or no post at Facebook were ever ours. */
export function planOf(network: Network, form: PostForm, more: Partial<SendPlan> = {}): SendPlan {
  const [first] = ACCOUNTS[network];
  if (first === undefined) throw new TypeError('no account');
  const { externalId, parentExternalId, facts } = first;
  const account: WireAccount = { externalId, parentExternalId, facts };
  return {
    account,
    now: NOW,
    sentAt: null,
    language: 'en',
    text: 'Open on Saturday.',
    title: null,
    link: null,
    externalId: null,
    linkCode: null,
    appId: APP,
    media: filesOf(form),
    options: {},
    ...more,
  };
}

export type MetaStage = WireStage & { network: Graph };
export function stageOf(network: Network, options: Partial<GraphOptions> = {}): MetaStage {
  const accounts = ACCOUNTS[network];
  const stage = {
    wire: WIRES[network],
    network: new Graph({ network, accounts, app: APP, secret: SECRET, ...options }),
    account: network === 'facebook' ? PAGE : ACCOUNT,
    token: TOKEN,
    secret: SECRET,
    plan: (form: PostForm) => planOf(network, form),
  };
  if (network === 'instagram') return stage;
  // Instagram's list names the Page of each account too, and its wire has no `fields`: both by hand there.
  const reached = accounts.filter((one) => one.token === TOKEN).map((one) => one.externalId);
  return { ...stage, accounts: reached, fieldsSaid: Graph.fieldsSaid };
}
