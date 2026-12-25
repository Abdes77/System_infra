// A speaker of Meta (Q41.1503, Q41.1504): it reads the real requests of the wire and answers in Meta's
// real form, so that the wire can run against a simulated platform. It is written from
// docs/research/advertising-wire-meta.md and Meta's pages and takes only types from the wire package: a
// mistake of the wire must show here, not be made a second time. It remembers nothing.
import type { WireResponse } from '@erp/ads-wire-meta';
import { changeAnswers, hearChange } from './speaker/changes.ts';
import { createAnswers, hearCreate } from './speaker/creates.ts';
import { errorAnswer, type Said } from './speaker/errors.ts';
import { extraAnswers, hearExtra } from './speaker/extras.ts';
import { figureAnswers, hearFigures } from './speaker/figures.ts';
import { hearLeads, leadAnswers } from './speaker/leads.ts';
import type { Hearer, Look, Sayer } from './speaker/look.ts';
import { hearManager, managerAnswers } from './speaker/manager.ts';
import { hearMedia, mediaAnswers } from './speaker/media.ts';
import { hearRead, readAnswers } from './speaker/reads.ts';
import { refuse, takeApart } from './speaker/request.ts';
import { hearResults, resultAnswers } from './speaker/results.ts';
import type { Heard, Speaker } from './speaker/types.ts';

export type { Said } from './speaker/errors.ts';
export type { Look, Money } from './speaker/look.ts';
export type { Heard, Json, Speaker } from './speaker/types.ts';

const HEARERS: readonly Hearer[] = [
  hearExtra,
  hearManager,
  hearRead,
  hearCreate,
  hearChange,
  hearMedia,
  hearFigures,
  hearLeads,
  hearResults,
];
const SAYERS: ReadonlyMap<string, Sayer> = new Map(
  Object.entries({
    ...readAnswers,
    ...createAnswers,
    ...changeAnswers,
    ...mediaAnswers,
    ...figureAnswers,
    ...leadAnswers,
    ...resultAnswers,
    ...managerAnswers,
    ...extraAnswers,
  }),
);

type PageOfRequest = (heard: Heard, look: Look) => string | null;
const inAddress: PageOfRequest = ({ objectIds: [page] }) => page ?? null;
/** The operations Meta answers to the token of one Page only, each with the Page its request acts on
 *  (null: nobody knows it, which counts as another Page's). Meta's guide shows the leads of a form with
 *  other tokens too; Q41.1551, 1 wants the Page's there, so a call without it must show. */
const ACTS_ON_PAGE: ReadonlyMap<string, PageOfRequest> = new Map<string, PageOfRequest>([
  ['listLeadForms', inAddress],
  ['createLeadForm', inAddress],
  ['subscribeLeads', inAddress],
  ['readPageFields', inAddress],
  ['removeLeadField', inAddress],
  ['listLeads', ({ objectIds: [form = ''] }, look) => look.pageOf(form)],
]);

/** Q41.1551, 2: the code Meta answers when the token of the Page is missing or another Page's. */
export function refusalOf(heard: Heard, look: Look): string | null {
  const pageOf = ACTS_ON_PAGE.get(heard.operation);
  if (!pageOf) return null;
  if (heard.asPage === null) return '190';
  return pageOf(heard, look) === heard.asPage ? null : '200';
}

export interface MetaSpeaker extends Speaker {
  /** With the wait and the field that Meta names, for which the shared type has no place yet. */
  say(heard: Heard, result: Said): WireResponse;
}

export function metaSpeaker(look: Look): MetaSpeaker {
  return {
    platform: 'meta',
    hear(request, { asPage }) {
      const parts = takeApart(request);
      for (const hear of HEARERS) {
        const heard = hear(parts, look);
        if (heard) return { ...heard, asPage };
      }
      const { method, path, query, body } = parts;
      const named = body ? Object.keys(body).join() : (query.get('fields') ?? '');
      return refuse(`nothing is known of ${method} /${path.join('/')} with "${named}"`);
    },
    say(heard, result) {
      const say = SAYERS.get(heard.operation);
      if (!say) throw new Error(`${heard.operation} is no operation of this speaker`);
      const refused = refusalOf(heard, look);
      if (refused !== null) return errorAnswer(refused, heard);
      if (!result.ok) return errorAnswer(result.code, heard, result.retryAfterMs, result.field);
      return say(heard, result.value, look);
    },
  };
}
