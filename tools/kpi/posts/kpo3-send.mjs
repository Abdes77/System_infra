// One document through `checkPost`, and each of its channels that may go out the whole way through the
// pretended wire until the post stands on a fresh pretended network.
import { NOTHING_PREPARED } from '../../../packages/posts/src/index.ts';
import {
  createPretendedNetwork,
  pretendedWire,
} from '../../../packages/posts/src/stand-in/index.ts';
import { mulberry32, seedOf } from '../automations-kernel/random.mjs';
import { checkPost, NO_ACCOUNT_FACTS, rulesOf, shapesFor } from './kpo3-parts.mjs';
import { between, pick } from './kpo3-texts.mjs';

const TOKEN = 'token-1';
const ACCOUNT = 'page-1';
const later = (ms, from) => new Date(Date.parse(from) + ms).toISOString();

/** What a channel is made of: a form, or `none` for files that are missing or do not go together. */
export function formOfFiles(files) {
  if (files.length === 0) return 'text';
  if (files.includes(undefined)) return 'none';
  if (files.every((one) => one.kind === 'picture'))
    return files.length === 1 ? 'picture' : 'pictures';
  return files.length === 1 ? 'video' : 'none';
}
/** The files of a channel in their order; an id nobody knows is undefined. */
export const filesOf = ({ ctx }, channel) =>
  channel.mediaIds.map((id) => ctx.media.find((one) => one.id === id));

/** The bytes of a finished picture: those the case asks for, else the least, the most or any between. */
function bytesOf(next, kase, { mediaId, minBytes, maxBytes }) {
  const wanted = kase.finished[mediaId];
  if (wanted !== undefined) return Math.min(maxBytes, Math.max(minBytes, wanted));
  return pick(next, [minBytes, maxBytes, between(next, minBytes, maxBytes)]);
}

/** What the sender hands to the wire: the finished files, and the link only where it has a field. */
export function planOf(next, kase, channelId) {
  const { doc, ctx } = kase;
  const channel = doc.channels[channelId];
  const { rules, account } = ctx.channels[channelId];
  const files = filesOf(kase, channel);
  const shapes = shapesFor(files, rules, channel.wishes);
  const media = files.map((file, i) => {
    const shape = shapes[i];
    const isPicture = file.kind === 'picture';
    const by = (isPicture ? rules.pictures : rules.video)?.by;
    // Where the answer of the check was thrown away, a file without a shape goes as it is.
    const { width, height } = shape.problem === null ? shape : file;
    return {
      mediaId: file.id,
      kind: file.kind,
      format: shape.format ?? file.format,
      codec: file.codec,
      width,
      height,
      bytes: isPicture && shape.problem === null ? bytesOf(next, kase, shape) : file.bytes,
      seconds: file.seconds,
      alt: Object.hasOwn(doc.base.alt, file.id) ? doc.base.alt[file.id] : '',
      ai: file.ai,
      url: by === 'address' ? `https://files.example.com/${i}?signature=s` : null,
    };
  });
  const form = formOfFiles(files);
  const isField = channel.link !== null && rules.link[form] === 'field';
  return {
    account: { externalId: ACCOUNT, parentExternalId: null, facts: account },
    now: ctx.now,
    sentAt: null,
    language: doc.language,
    text: channel.text,
    title: channel.title,
    link: isField ? { url: channel.link, title: channel.linkTitle } : null,
    externalId: null,
    linkCode: null,
    appId: null,
    media,
    options: channel.options,
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What is not as the document says on the post that stands there; null: nothing. */
function strayOf(plan, posts) {
  if (posts.length !== 1) return `${posts.length} posts`;
  const [post] = posts;
  if (post.text !== plan.text) return 'another text';
  if (post.title !== plan.title) return 'another title';
  if (!same(post.link, plan.link)) return 'another link';
  if (post.media.length !== plan.media.length) return 'another number of files';
  return null;
}

/**
 * Sends `plan` to a fresh network that behaves by `rules`. `refused` is the code of whatever kept the
 * post from standing there as it is, or null; `parts`: how the files were cut.
 */
export function send(network, plan, { rules = rulesOf(network), worksForMs = 0 } = {}) {
  const facts = plan.account.facts ?? NO_ACCOUNT_FACTS;
  const accounts = [
    { externalId: ACCOUNT, parentExternalId: null, name: 'Page', token: TOKEN, facts },
  ];
  const net = createPretendedNetwork(rules, { accounts, worksForMs });
  const wire = pretendedWire(network);
  const parts = [];
  let t = plan;
  let done = NOTHING_PREPARED;
  const pass = (ms) => {
    t = { ...t, now: later(ms, t.now) };
  };
  const ask = (r) => {
    if (r.bodyOf !== undefined) parts.push(r.bodyOf);
    const [answer] = net.handle(r, { now: t.now, token: TOKEN });
    return answer.response;
  };
  const ended = (refused) => ({ refused, parts, plan });

  for (let calls = 0; ; calls += 1) {
    if (calls > 500) return ended('prepare comes to no end');
    const r = wire.prepare(t, done);
    if (r === null) break;
    const said = wire.readPrepare(ask(r), t, done);
    if (!said.ok) return ended(said.error.code);
    if (said.value.kind === 'wait') pass(said.value.ms);
    else done = said.value;
    pass(1_000);
  }
  t = { ...t, sentAt: t.now };
  const sent = wire.readPublish(ask(wire.publish(t, done, 'attempt-1')), t, done);
  if (!sent.ok) return ended(sent.error.code);
  t = { ...t, externalId: sent.value.externalId };

  let step = null;
  for (let looks = 0; ; looks += 1) {
    if (looks > 50) return ended('a look comes to no end');
    const seen = wire.readLook(ask(wire.look(t, done, step)), t, done, step);
    if (!seen.ok) return ended(seen.error.code);
    const { state } = seen.value;
    if (state === 'published') break;
    if (state !== 'not_yet') return ended(`a look says ${state}`);
    step = null;
    pass(60_000);
  }
  return ended(strayOf(plan, net.standing(t.now)));
}

/** The keys of the channels of a document that may be anything. */
function channelIdsOf(doc) {
  try {
    return Object.keys(doc.channels);
  } catch {
    return [];
  }
}
function safeForm(kase, id) {
  try {
    return formOfFiles(filesOf(kase, kase.doc.channels[id]));
  } catch {
    return 'none';
  }
}

/**
 * What became of one document: for each channel its network, form, the codes the check refused it with,
 * or how it was sent. `exceptions`: what either side threw. `ignore`: the check's answer is thrown away.
 */
export function judgeCase(kase, seed = 0, { rules = {}, ignore = false } = {}) {
  const exceptions = [];
  let issues;
  try {
    issues = checkPost(kase.doc, kase.ctx).filter((one) => one.severity === 'error');
  } catch (error) {
    return { pairs: [], isWhole: false, exceptions: [`checkPost: ${error?.message}`] };
  }
  const ids = [...new Set([...Object.keys(kase.ctx.channels), ...channelIdsOf(kase.doc)])];
  const inDoc = new Set(channelIdsOf(kase.doc));
  const pairs = ids.flatMap((id) => {
    const known = Object.hasOwn(kase.ctx.channels, id) ? kase.ctx.channels[id] : null;
    // A name longer than 200 signs is cut in an issue.
    const against = issues.filter(
      (one) => one.channelId === null || one.channelId === id.slice(0, 200),
    );
    if (!inDoc.has(id) && against.length === 0) return [];
    const pair = {
      id,
      network: known?.rules.network ?? 'unknown',
      form: known === null ? 'any' : safeForm(kase, id),
      codes: [...new Set(against.map((one) => one.problem ?? one.code))],
      sent: null,
    };
    if (against.length > 0 && !ignore) return [pair];
    if (known === null)
      return [{ ...pair, sent: { refused: 'no such network', parts: [], plan: null } }];
    try {
      const plan = planOf(mulberry32(seedOf(seed, ids.indexOf(id))), kase, id);
      const { worksForMs } = kase;
      pair.sent = send(pair.network, plan, { rules: rules[pair.network], worksForMs });
    } catch (error) {
      exceptions.push(`${pair.network}: ${error?.message}`);
    }
    return [pair];
  });
  return { pairs, isWhole: issues.length === 0, exceptions };
}
