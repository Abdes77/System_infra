// What the share form holds, what of it can be said before anything is sent, the input of
// `screens.share` it makes, and what an error of that call means (docs/design/part-46.md, track
// TAS5). No text here: a problem names its catalog key. Whether an address is right, and every
// right, is judged by the server alone.
import type { ScreenDoc, TenantContract } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import type { ContractRouterClient } from '@orpc/contract';
import { errorCodeOf, toDataError } from '../data/errors.ts';

export type ShareClient = Pick<ContractRouterClient<TenantContract>['screens'], 'share'>;
export type ShareInput = Parameters<ShareClient['share']>[0];
export type ShareAnswer = Awaited<ReturnType<ShareClient['share']>>;

/** The limits of the contract, said at the field before anything is sent. */
export const LIMITS = { emails: 5, address: 254, title: 120, note: 500 } as const;

/** What the person chose and typed. */
export interface Fields {
  kind: ShareInput['kind'];
  /** How a link goes; a copy always goes by mail. */
  to: ShareInput['to'];
  title: string;
  emails: string;
  note: string;
}
export const EMPTY: Fields = { kind: 'link', to: 'link', title: '', emails: '', note: '' };

/** One thing that is wrong: the key of its text, and the address it is about. */
export interface Problem {
  key: string;
  address?: string;
}
/** The fields a problem can stand at; `form` is the place above the buttons. */
export type Place = 'kind' | 'title' | 'emails' | 'note' | 'form';
export type Problems = Partial<Record<Place, Problem[]>>;

export const byMail = ({ kind, to }: Pick<Fields, 'kind' | 'to'>): boolean =>
  kind === 'copy' || to === 'email';

/** The addresses in a text, each once (case is ignored, as the server does), in their order. */
export function addressesIn(text: string): string[] {
  const seen = new Map<string, string>();
  for (const part of text.split(/[\r\n,;]+/)) {
    const address = part.trim();
    const same = address.toLowerCase();
    if (address && !seen.has(same)) seen.set(same, address);
  }
  return [...seen.values()];
}

/** What the browser can say itself: no address, one too many, a text too long. */
export function problemsOf(fields: Fields): Problems {
  const out: Problems = {};
  if (fields.title.trim().length > LIMITS.title) out.title = [{ key: 'sharing:form.titleLong' }];
  if (!byMail(fields)) return out;
  const addresses = addressesIn(fields.emails);
  const long = addresses.filter((address) => address.length > LIMITS.address);
  if (addresses.length === 0) out.emails = [{ key: 'records:share.error.emails.required' }];
  else if (addresses.length > LIMITS.emails) out.emails = [{ key: 'sharing:form.emailsMany' }];
  else if (long.length > 0) {
    out.emails = long.map((address) => ({ key: 'sharing:form.addressLong', address }));
  }
  if (fields.note.trim().length > LIMITS.note) out.note = [{ key: 'sharing:form.noteLong' }];
  return out;
}

/** The input of `screens.share`: a field that is empty or not shown is not in it. */
export function inputOf(
  fields: Fields,
  with_: { screen: ScreenDoc; lang: string; commandId: string },
): ShareInput {
  const mail = byMail(fields);
  const title = fields.title.trim();
  const note = fields.note.trim();
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return {
    screen: with_.screen,
    kind: fields.kind,
    to: mail ? 'email' : 'link',
    ...(title ? { title } : {}),
    ...(mail ? { emails: addressesIn(fields.emails) } : {}),
    ...(mail && note ? { note } : {}),
    lang: with_.lang,
    ...(timeZone ? { timeZone } : {}),
    commandId: with_.commandId,
  };
}

/** The id of one command (`commandId`). */
export const newCommand = (): string => newId();

const FAILED = 'sharing:form.failed';

/**
 * Where a refusal stands and with which text, or `unknown` when nobody can say whether the share
 * was made: no answer at all, or one of 500 and above, also of a proxy in between. (That is why it
 * is not `endedWithoutAnswer` of `data/errors.ts`, which calls such a one an answer.) `hasText`
 * tells whether the catalog has a key; a code without a text gives the general one.
 */
export function outcomeOf(
  error: unknown,
  sent: ShareInput,
  hasText: (key: string) => boolean,
): Problems | 'unknown' {
  const status = (error as { status?: unknown } | null)?.status;
  const answered =
    typeof status === 'number' ? status < 500 : typeof errorCodeOf(error) === 'string';
  if (!answered) return 'unknown';
  const out: Problems = {};
  for (const { path, code } of toDataError(error).issues ?? []) {
    // `emails.2` is about `emails`, `screen.root.slots` about `screen`.
    const name = /^[a-z]+/i.exec(path)?.[0] ?? '';
    const key = `records:share.error.${name}.${code}`;
    const known = /^\w+$/.test(code) && hasText(key);
    const place = name === 'emails' || name === 'note' || name === 'kind' ? name : 'form';
    const at = /^emails\.(\d+)$/.exec(path)?.[1];
    const address = at === undefined ? undefined : sent.emails?.[Number(at)];
    const problem = { key: known ? key : FAILED, ...(address ? { address } : {}) };
    out[place] ??= [];
    const there = out[place];
    if (!there.some((p) => p.key === problem.key && p.address === problem.address)) {
      there.push(problem);
    }
  }
  return Object.keys(out).length > 0 ? out : { form: [{ key: FAILED }] };
}

/** The server said that the id of the command itself is of no use: the next press takes another. */
export const refusesCommand = (error: unknown): boolean =>
  toDataError(error).issues?.some(({ path }) => path === 'commandId') ?? false;
