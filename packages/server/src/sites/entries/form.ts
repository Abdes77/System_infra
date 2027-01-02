// The form of a website (track TWS8, autobuild/SPEC.md Q45.802, Q45.803, Q45.811): `POST /_s/form`
// takes what a person sent through the door, stores it once and leads to `GET /_s/form/sent`, which
// thanks. In this order: the door, the place, the fields, the visitor, the one change, the
// count of the day (./day.ts), the answer.
//
// `usedBy: 'caller'` (../door/index.ts, point 1): the change claims `ticket.command` for these very
// words, so the same sending again gets the first answer, and other words with a used ticket are
// asked about once more. `suspect` is stored with the entry and told to nobody. No lead is looked
// for: neither the answer nor its time can depend on whether there is one. What a stranger wrote
// goes into the entry and onto the page that answers him, never into a header, a log or an error.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  getTenantDb,
  isDbUnavailable,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { FormAnswer } from '@erp/site';
import {
  askAgain,
  type Confirm,
  type DoorDeps,
  type DoorResult,
  DoorUnavailable,
  doorRefusal,
  type FormValues,
  openDoor,
  type Ticket,
} from '../door/index.ts';
import { lineOf } from '../door/rules.ts';
import { kindOf } from '../door/table.ts';
import { notFound, plainAnswer } from '../headers.ts';
import type { SiteRef } from '../host.ts';
import { TICKET_LIMIT } from '../routes.ts';
import type { LiveSite, SiteRoute } from '../serve.ts';
import { visitorOf } from '../visitor.ts';
import {
  anyForm,
  drawAnswer,
  keptDoc,
  pageAnswer,
  sentPath,
  wantsPage,
  wordsOf,
} from './answer-page.ts';
import type { EntryAnswer, EntryPerson } from './answers.ts';
import { countStored, dayIsOver } from './day.ts';
import { readFields, typedValues } from './fields.ts';
import { FORM_PATH, type FormPlace, formPlace, sentFrom } from './place.ts';
import { refusalPage } from './refusal-page.ts';
import { storeEntry } from './store.ts';

/** The feature without which a website has no form. */
const FORMS_FEATURE = 'sites.forms';

const ACTION = 'site.form.sent';
const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/** The same words came before with this ticket; the change rolls back. */
class SentBefore extends Error {}

/**
 * The ticket stored an entry so long ago that the log of commands forgot with which words (it is
 * swept after days, a ticket that ran out is carried on for ever); the change rolls back.
 */
class WordsForgotten extends Error {}

const refOf = ({ tenantId, siteId, host }: LiveSite): SiteRef => ({ tenantId, siteId, host });

interface Sending {
  site: LiveSite;
  ticket: Ticket;
  suspect: boolean;
  person: EntryPerson;
  answers: EntryAnswer[];
  visitor: Awaited<ReturnType<typeof visitorOf>>;
  landingUrl: string | null;
}

/**
 * Stores the sending once. `before`: these words came with this ticket before and are stored since.
 * `other`: other words came with it before, or nobody knows any more which did; nothing was stored.
 */
async function stored(sending: Sending): Promise<'now' | 'before' | 'other'> {
  const { site, ticket, suspect, person, answers, visitor, landingUrl } = sending;
  const ref = refOf(site);
  const actor = { userId: null, staffId: null, requestId: newId() };
  const change: Change<string> = {
    actor,
    action: ACTION,
    object: { kind: 'site', id: site.siteId },
    authorize: async (tx) => {
      const claim = await claimCommand(tx, {
        commandId: ticket.command,
        actor,
        action: ACTION,
        object: { kind: 'site.sending', id: `${site.siteId}:${ticket.digest}` },
      });
      if (claim.replay) throw new SentBefore();
    },
    validate: async () => {},
    apply: async (tx) => {
      const { entryId, repeated } = await storeEntry(tx, {
        site: ref,
        ticket,
        kind: 'form',
        reference: null,
        hold: false,
        person,
        answers,
        suspect,
        visitorId: visitor?.id ?? null,
        landingUrl,
        consent: visitor === null ? 'unknown' : visitor.marketing ? 'granted' : 'denied',
      });
      // Never "sent" for words that may be new: they would be lost without a word.
      if (repeated) throw new WordsForgotten();
      await completeCommand(tx, ticket.command, {
        typeId: site.siteId,
        id: entryId,
        version: 1,
      });
      return entryId;
    },
    audit: (entryId) => ({ entryId }),
    events: (entryId) => [{ topic: ACTION, payload: { siteId: site.siteId, entryId } }],
  };
  try {
    await commitChange(getTenantDb(site.tenantId), change);
    return 'now';
  } catch (error) {
    if (error instanceof SentBefore) return 'before';
    if (error instanceof WordsForgotten) return 'other';
    if (error instanceof ValidationError && error.issues.some((i) => i.code === 'key_reused')) {
      return 'other';
    }
    throw error;
  }
}

/** The form of this place once more, with what was typed. */
function formAgain(
  request: Request,
  site: LiveSite,
  place: FormPlace,
  asked: Confirm,
  errors?: FormAnswer['errors'],
): Response {
  const { doc, page, section, content } = place;
  const from = sentFrom(request, site, asked.body);
  const language = wordsOf(request, doc, from)?.language;
  if (language === undefined) return notFound(false);
  const answer: FormAnswer = {
    state: errors ? 'errors' : 'confirm',
    values: typedValues(content, asked.body),
    errors,
    ticket: asked.ticket,
    place: asked.place,
    from,
  };
  const shown = { ...site, versionId: asked.place.versionId };
  const html = drawAnswer(shown, { doc, page, language, section, answer });
  return pageAnswer(errors ? 422 : 200, html);
}

/** The question of the door, for the script or for a person; no form stands at a wrong place. */
async function question(request: Request, site: LiveSite, asked: Confirm): Promise<Response> {
  if (!wantsPage(request)) return doorRefusal(asked);
  const place = await formPlace(site, asked.place);
  return place === null ? notFound(false) : formAgain(request, site, place, asked);
}

/**
 * What the door refused. `too_many` is a page that leaves the browser's way back to the filled
 * form: the door gives no words with a refusal. The others meet nobody who used a form of ours but
 * one whose text is many times too long, and are their status alone.
 */
async function refused(
  request: Request,
  site: LiveSite,
  sent: Exclude<DoorResult, { ok: true } | Confirm>,
): Promise<Response> {
  if (!wantsPage(request)) return doorRefusal(sent);
  return sent.status === 429 ? refusalPage(request, site, 'too_many') : plainAnswer(sent.status);
}

/**
 * The codes of a database that gave no answer, went away, had no room in time or moves the tenant.
 * Inside the change its last statement may have been the commit, so nobody knows what is stored.
 */
const NO_ANSWER: ReadonlySet<unknown> = new Set([
  // Of `@erp/db` (`NoAnswerError` and the others that end a wait), then of the door.
  ...['NO_ANSWER', 'PLATFORM_TIMEOUT', 'TRANSACTION_TIMEOUT', 'TENANT_BUSY'],
  ...['TENANT_MOVING', 'TENANT_MOVED', 'TENANT_NOT_HOSTED', 'door_unavailable'],
  // Of the driver and the socket.
  ...['CONNECT_TIMEOUT', 'CANCEL_UNANSWERED', 'CONNECTION_CLOSED', 'CONNECTION_DESTROYED'],
  ...['CONNECTION_ENDED', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE'],
  // Of the server: a statement or a wait past its time, a connection it ended or does not take.
  ...['57014', '55P03', '25P03', '57P01', '57P02', '57P03', '53300'],
]);
const gaveNoAnswer = (error: unknown): boolean =>
  isDbUnavailable(error) || NO_ANSWER.has((error as { code?: unknown } | null)?.code);

/**
 * A sending that got no answer from a database. Never "sent", and never "not sent". The script
 * keeps its ticket over a 5xx without `x-door` and asks the person to press again; a person without
 * script gets a page that, loaded again, sends the same words with the same ticket, which are
 * stored once.
 */
async function sendOrTellSo(request: Request, site: LiveSite, deps: DoorDeps): Promise<Response> {
  try {
    return await send(request, site, deps);
  } catch (error) {
    if (!wantsPage(request)) {
      if (error instanceof DoorUnavailable) return plainAnswer(503);
      throw error;
    }
    if (!gaveNoAnswer(error)) throw error;
    const { tenantId, siteId } = site;
    console.error('sites.form.no_answer', { tenantId, siteId, kind: kindOf(error) });
    return refusalPage(request, site, 'no_answer');
  }
}

async function send(request: Request, site: LiveSite, deps: DoorDeps): Promise<Response> {
  const ref = refOf(site);
  const line = lineOf('form', {});
  if (line === undefined) throw new TypeError('the form has no line in DOOR_RULES');
  // Over the day's limit everybody is asked for a sum, and nobody is refused for it.
  const rule = (await dayIsOver(site.tenantId, deps)) ? { ...line, proofAfter: 0 } : line;
  const sent = await openDoor(request, ref, rule, deps);
  if (!sent.ok) {
    return 'ticket' in sent ? question(request, site, sent) : refused(request, site, sent);
  }

  const { ticket, suspect } = sent;
  const body: FormValues = sent.body;
  const place = await formPlace(site, ticket);
  if (place === null) return notFound(false);

  const landingUrl = sentFrom(request, site, body);
  // Made before the change: nothing after it may turn what was stored into an error.
  const language = wordsOf(request, place.doc, landingUrl)?.language ?? '';
  const fields = readFields(place.content, typedValues(place.content, body), {
    language,
    languages: place.doc.languages,
  });
  const page = wantsPage(request);
  if (!fields.ok) {
    const { errors } = fields;
    if (!page)
      return Response.json({ state: 'errors', errors }, { status: 422, headers: NO_STORE });
    // Nothing was stored with the ticket that came, and the door hands out no ticket's text again.
    return formAgain(request, site, place, askAgain(ref, { ticket, body }, deps), errors);
  }

  const visitor = await visitorOf(request, ref);
  const done = page
    ? new Response(null, {
        status: 303,
        headers: { ...NO_STORE, Location: sentPath({ page: place.page, language }) },
      })
    : Response.json({ state: 'sent' }, { headers: NO_STORE });
  const { person, answers } = fields;
  const was = await stored({ site, ticket, suspect, person, answers, visitor, landingUrl });
  if (was === 'other') return question(request, site, askAgain(ref, { ticket, body }, deps));
  // The same sending once more used up its part of the day the first time.
  if (was === 'now') await countStored(site.tenantId, deps);
  return done;
}

/** The thanks, the same for everybody and whoever asks: no address of it says that a thing was sent. */
async function thanks(request: Request, site: LiveSite): Promise<Response> {
  const doc = await keptDoc(site, site.versionId);
  const words = doc && wordsOf(request, doc, null);
  if (!doc || !words) return notFound(false);
  const answer: FormAnswer = { state: 'sent' };
  return pageAnswer(200, drawAnswer(site, { ...words, doc, section: anyForm(words.page), answer }));
}

/** The two addresses; `door` is for the tests. */
export const formRoutes = (deps: { door?: DoorDeps } = {}): readonly SiteRoute[] => [
  {
    method: 'POST',
    path: FORM_PATH,
    needs: 'live',
    feature: FORMS_FEATURE,
    // The ticket route's: one address sends to one host no more often than it asks for tickets.
    limit: TICKET_LIMIT,
    handle: (request, site) => sendOrTellSo(request, site as LiveSite, deps.door ?? {}),
  },
  {
    method: 'GET',
    path: '/_s/form/sent',
    needs: 'live',
    feature: FORMS_FEATURE,
    handle: (request, site) => thanks(request, site as LiveSite),
  },
];
