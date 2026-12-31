// The cases for what stands there, against what was sent: the link, the files, an offer, and every post of a
// list that a look goes through. A network refuses none of these faults: a post without its picture is a
// right post too. So only what the stage's `standing` tells can show them.
import { rulesOf } from '../rules/index.ts';
import type { ChannelRules, PostForm } from '../rules.ts';
import { instantOf, msOf } from '../time.ts';
import type { SendPlan } from '../wire.ts';
import type { StandingPost } from './network.ts';
import {
  DAY,
  fillsPages,
  HOUR,
  must,
  PAGE_MOST,
  SECOND,
  Sending,
  type Stage,
  same,
  type WireCase,
} from './sending.ts';

const LINK = 'https://ours.example.com/a?utm_source=post&utm_campaign=abc123';

/** Sends the plan of the stage with `more` in it, and answers what stands there. */
function arrived(
  stage: Stage,
  form: PostForm,
  more: (t: SendPlan) => Partial<SendPlan> = () => ({}),
): { sent: SendPlan; post: StandingPost } {
  const one = new Sending(stage, form);
  one.plan = { ...one.plan, ...more(one.plan) };
  const sent = one.plan;
  publish(one);
  one.stands(1, 'after the sending');
  one.pass(HOUR);
  const [post] = stage.network.standing(instantOf(one.now), stage.account);
  must(post !== undefined, 'no post stands there');
  return { sent, post };
}
function publish(one: Sending): void {
  one.prepare();
  const [first] = one.send();
  must(first !== undefined, 'no answer to the sending');
  const said = one.readSent(first.response);
  must(said.ok, `the sending: ${JSON.stringify(said)}`);
}

/** The plan with a link: in its field, or in the text where the network has none. */
function linked(t: SendPlan, form: PostForm, rules: ChannelRules): Partial<SendPlan> {
  if (rules.link[form] === 'in_text') return { text: `Hello ${LINK}` };
  const isBarred = rules.choices.some(({ key, link }) =>
    link?.bars.includes((Object.hasOwn(t.options, key) && t.options[key]) || ''),
  );
  return {
    link: t.link ?? { url: LINK, title: rules.linkTitle === null ? null : 'Our page' },
    options: isBarred ? {} : t.options,
  };
}

function linkArrives(stage: Stage, form: PostForm): void {
  const rules = rulesOf(stage.wire.network);
  // One in the text is compared with the text (`Sending.stands`).
  const { sent, post } = arrived(stage, form, (t) => linked(t, form, rules));
  if (sent.link === null) return;
  const { url, title } = sent.link;
  must(post.link?.url === url, `the link ${url} does not stand there, but ${post.link?.url}`);
  const isTitled = rules.linkTitle === null || post.link.title === title;
  must(isTitled, `the title of the link is '${post.link.title}', not '${title}'`);
}

function filesArrive(stage: Stage, form: PostForm): void {
  const { sent, post } = arrived(stage, form);
  const of = (files: readonly { mediaId: string; kind: string }[]) =>
    files.map(({ mediaId, kind }) => `${kind} ${mediaId}`);
  const [want, got] = [of(sent.media), of(post.media)];
  must(want.length > 0, `the plan of the stage for ${form} has no file`);
  must(same(got, want), `the files that stand there: [${got}], not [${want}]`);
}

/** Google shows an offer in a way of its own; sent as a plain post it would lose days, code and address. */
function offerArrives(stage: Stage, form: PostForm): void {
  const dayOf = (ms: number) => instantOf(ms).slice(0, 10);
  const { sent, post } = arrived(stage, form, (t) => ({
    link: null,
    options: {
      topic: 'offer',
      heading: 'Spring sale',
      from: dayOf(msOf(t.now)),
      to: dayOf(msOf(t.now) + 7 * DAY),
      code: 'BOATS-42',
      terms: 'While it lasts',
      redeem_at: LINK,
    },
  }));
  for (const [key, answer] of Object.entries(sent.options)) {
    const got = Object.hasOwn(post.options, key) ? post.options[key] : undefined;
    must(got === answer, `the offer stands there without its ${key}: ${got}, not ${answer}`);
  }
}

/** The public posts of all pages of a look; null: it found the post without a list. */
function listOf(one: Sending): { ids: string[]; pages: number } | null {
  const { wire } = one.stage;
  const ids: string[] = [];
  let pages = 0;
  let step: string | null = null;
  for (let n = 0; n < 100; n += 1) {
    const [first] = one.ask(wire.look(one.plan, one.done, step));
    must(first !== undefined, 'no answer to a look');
    const said = wire.readLook(first.response, one.plan, one.done, step);
    must(said.ok, `a look: ${JSON.stringify(said)}`);
    const { value } = said;
    if (value.state === 'published') return null;
    if (value.state === 'more') step = value.step;
    else {
      must(value.state === 'candidates', `a look says ${value.state}`);
      ids.push(...value.posts.flatMap((p) => (p.state === 'public' ? [p.externalId] : [])));
      if (value.posts.length > 0) pages += 1;
      if (value.next === null) return { ids, pages };
      step = value.next;
    }
  }
  throw new Error('a look comes to no end');
}

/** The first post is looked for while more and more newer ones stand before it. */
function looksThroughPages(stage: Stage, form: PostForm): void {
  const { network, account } = stage;
  const one = new Sending(stage, form);
  const { perDay, postedToday } = one.plan.account.facts;
  const daily = perDay ?? rulesOf(stage.wire.network).perDay[form] ?? PAGE_MOST;
  const seen = new Set<string>();
  /** Sends a post and answers its id. */
  const make = (n: number): string => {
    const next = n === 1 ? one : new Sending(stage, form);
    if (next !== one) {
      next.now = one.now;
      next.key = `attempt-${n}`;
      next.plan = { ...next.plan, text: `Hello again, number ${n}` };
      next.pass(SECOND);
    }
    publish(next);
    one.pass(next.now - one.now + HOUR);
    const standing = network.standing(instantOf(one.now), account);
    const made = standing.find(({ id }) => !seen.has(id));
    must(made !== undefined && standing.length === n, `${standing.length} posts, not ${n}`);
    seen.add(made.id);
    return made.id;
  };
  const made = make(1);
  // Found by its draft, as at TikTok: there is no list to go through.
  if (listOf(one) === null) return;
  fillsPages(
    'the list of posts',
    (n) => (n === 1 ? made : make(n)),
    () => listOf(one) ?? { ids: [], pages: 0 },
    Math.min(PAGE_MOST, daily - (postedToday ?? 0)),
  );
}

/** For one form; `isFirst`: the one that the cases that need no form of their own take. */
export function wholeCases(stage: () => Stage, form: PostForm, isFirst: boolean): WireCase[] {
  const { network } = stage().wire;
  const rules = rulesOf(network);
  const cases: WireCase[] = [];
  const add = (name: string, run: (stage: Stage, form: PostForm) => void) =>
    cases.push({ name: `${form}: ${name}`, run: () => run(stage(), form) });
  if (rules.link[form] !== 'none') add('the link arrives', linkArrives);
  if (form !== 'text') add('the files arrive', filesArrive);
  if (network === 'google_business') add('an offer arrives as one', offerArrives);
  // Of a draft a look asks by its id.
  if (isFirst && rules.once[form] !== 'two_step')
    add('a look goes through all pages', looksThroughPages);
  return cases;
}
