// Posts that each network takes, by hand from its rule file, for the tests of the pretended networks.
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '../../src/limits.ts';
import { rulesOf } from '../../src/rules/index.ts';
import type { ChannelRules, Network, PostForm } from '../../src/rules.ts';
import {
  createPretendedNetwork,
  type PretendedAccount,
  type PretendedNetwork,
  type PretendedOptions,
  pretendedWire,
} from '../../src/stand-in/index.ts';
import type {
  Prepared,
  PublishAnswer,
  SendMedia,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '../../src/wire.ts';

export const NOW = '2027-01-04T08:00:00.000Z';
export const later = (ms: number, from = NOW): string =>
  new Date(Date.parse(from) + ms).toISOString();

export const ACCOUNT: PretendedAccount = {
  externalId: 'page-1',
  parentExternalId: null,
  name: 'Page',
  token: 'token-1',
  facts: NO_ACCOUNT_FACTS,
};

export const FORMS: Readonly<Record<Network, readonly PostForm[]>> = {
  facebook: ['text', 'picture', 'pictures', 'video'],
  instagram: ['picture', 'pictures', 'video'],
  linkedin: ['text', 'picture', 'pictures', 'video'],
  google_business: ['text', 'picture'],
  tiktok: ['video'],
  x: ['text', 'picture', 'pictures', 'video'],
  youtube: ['video'],
};
export const NETWORK_FORMS = Object.entries(FORMS).flatMap(([network, forms]) =>
  forms.map((form) => [network as Network, form] as const),
);

export const picture = (more: Partial<SendMedia> = {}): SendMedia => ({
  mediaId: 'p1',
  kind: 'picture',
  format: 'jpeg',
  width: 1080,
  height: 1080,
  bytes: 400_000,
  seconds: null,
  alt: 'A boat',
  ai: false,
  url: 'https://files.example.com/p1?signature=s',
  ...more,
});
/** 11,000,000 bytes: three parts at LinkedIn, X and YouTube, two at TikTok. */
export const video = (more: Partial<SendMedia> = {}): SendMedia => ({
  ...picture(),
  mediaId: 'v1',
  kind: 'video',
  format: 'mp4',
  width: 1080,
  height: 1920,
  bytes: 11_000_000,
  seconds: 20,
  url: 'https://files.example.com/v1?signature=s',
  ...more,
});

const MEDIA: Readonly<Record<PostForm, readonly SendMedia[]>> = {
  text: [],
  picture: [picture()],
  pictures: [picture(), picture({ mediaId: 'p2' }), picture({ mediaId: 'p3' })],
  video: [video()],
};
const OPTIONS: Partial<Record<Network, Readonly<Record<string, string>>>> = {
  tiktok: {
    visibility: 'everyone',
    comment: 'on',
    duet: 'off',
    stitch: 'off',
    advertising: 'none',
    music_declared: 'yes',
  },
  youtube: { made_for_children: 'no' },
};

export const planOf = (
  network: Network,
  form: PostForm,
  more: Partial<SendPlan> = {},
): SendPlan => ({
  account: { externalId: 'page-1', parentExternalId: null, facts: NO_ACCOUNT_FACTS },
  now: NOW,
  sentAt: null,
  language: 'en',
  text: 'Hello',
  title: network === 'youtube' ? 'A film' : null,
  link: null,
  externalId: null,
  linkCode: null,
  appId: null,
  media: MEDIA[form],
  options: OPTIONS[network] ?? {},
  ...more,
});

export interface Sent {
  /** The refusal, `<class> <code>`, or how the post was taken. */
  said: string;
  done: Prepared;
  calls: WireRequest[];
  answers: WireResponse[];
  now: string;
}
const spoken = (said: WireAnswer<unknown>): string =>
  said.ok ? (said.value as PublishAnswer).state : `${said.error.class} ${said.error.code}`;

/** Sends `t` to the end, or to the first refusal. `renew`: which network takes the next call. */
export function sendTo(
  net: PretendedNetwork,
  network: Network,
  t: SendPlan,
  key = 'key-1',
  renew: (net: PretendedNetwork) => PretendedNetwork = (one) => one,
): Sent & { net: PretendedNetwork } {
  const wire = pretendedWire(network);
  const sent = {
    said: '',
    done: NOTHING_PREPARED,
    calls: [],
    answers: [],
    now: t.now,
    net,
  } as Sent & {
    net: PretendedNetwork;
  };
  const ask = (r: WireRequest): WireResponse => {
    sent.net = renew(sent.net);
    const [first] = sent.net.handle(r, { now: sent.now, token: 'token-1' });
    if (first === undefined) throw new Error('no answer');
    sent.calls.push(r);
    sent.answers.push(first.response);
    return first.response;
  };
  for (;;) {
    const r = wire.prepare({ ...t, now: sent.now }, sent.done);
    if (r === null) break;
    const said = wire.readPrepare(ask(r), t, sent.done);
    sent.said = spoken(said);
    if (!said.ok) return sent;
    if (said.value.kind === 'wait') sent.now = later(said.value.ms, sent.now);
    else sent.done = said.value;
  }
  sent.said = spoken(wire.readPublish(ask(wire.publish(t, sent.done, key)), t, sent.done));
  return sent;
}

/** What a fresh network says of one post, and how many posts stand there an hour later. */
export function judgeOf(
  network: Network,
  t: SendPlan,
  { rules = rulesOf(network), ...options }: PretendedOptions & { rules?: ChannelRules } = {},
): string {
  const net = createPretendedNetwork(rules, options);
  const { said } = sendTo(net, network, t);
  return `${said}, ${net.standing(later(3_600_000, t.now)).length}`;
}
