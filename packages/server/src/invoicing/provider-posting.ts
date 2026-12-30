// What posting an invoice of a company whose tax a provider computes needs beside `post.ts` (T15US07;
// design part 15, R5; Q15.133): the hash that ties the provider's answer to the rows it was asked
// for, who a draft may wait for, and the one question before the change. Nothing here writes. It
// takes connections of its own: call it before a `commitChange`, never inside one, except
// `documentHash` and `asksAgain`, which run on what they are given. Server only.
import { type Actor, type TenantDb, type TenantReadTx, ValidationError } from '@erp/db';
import type { RecordTypeDef } from '@erp/records';
import { isSystemField } from '@erp/records/model';
import type { VatDeps } from '../finance/vat.ts';
import { MoneyEntityNotFound } from '../money/entities.ts';
import { requirePack } from '../packs/index.ts';
import type { PrincipalRef } from '../workflows/principal.ts';
import type { ComputedInvoice, InvoiceInput } from './compute.ts';
import type { InvoicingContext, InvoicingTypes } from './context.ts';
import { SHIP_TO } from './load.ts';
import type { InvoiceDocument } from './rows.ts';
import { askTaxProvider, type ProviderTaxAnswer } from './tax-provider-engine.ts';
import type { PostingQuestions } from './tax-quotes.ts';
import { contentHash, openWaitOf, type TaxWait } from './tax-waits.ts';

export interface PostDeps extends VatDeps {
  /**
   * Whom the draft waits for when the tax provider does not answer: the user of a request without
   * it, the role a job acts as with it.
   */
  principal?: PrincipalRef;
}

/** What a person's posting counts its questions with; the job's retry has none. */
export type CountedQuestions = Partial<Pick<PostingQuestions, 'beforeQuestion' | 'unanswered'>>;

/** What a job that tries a waiting draft again passes beside it. */
export interface RetryDeps extends PostDeps {
  /** The wait as the job read it. */
  retryOf?: TaxWait;
  /**
   * Whether the principal may still post the document, read anew: asked once more when everything is
   * read and the provider has answered, right before the change.
   */
  stillAllowed?: () => Promise<boolean>;
}

/** What a posting that waits answers: the document is a draft still and has no number. */
export interface WaitingPosting {
  status: 'waiting_tax_provider';
  /** The version of the draft now. */
  version: number;
  /** When it is tried again, ISO, UTC. */
  nextAttemptAt: string;
}

/** What a posting read for a tax provider, beside what every posting reads. */
export interface ProviderPosting {
  /** `documentHash` of the rows the provider was asked for. */
  hash: string;
  /** Null: it does not answer now, and the draft has to wait. */
  answer: ProviderTaxAnswer | null;
  /** Null: nobody a draft can wait for. */
  principal: PrincipalRef | null;
  /**
   * The wait whose retry this is: it must still be open, and not renewed, when the document is posted.
   * Asked anew by the same command, it may name another rate and another total.
   */
  retryOf?: TaxWait;
}

/** The columns of the ship-to of an invoice, which are filled together or not at all. */
export const SHIP_TO_COLUMNS: readonly string[] = Object.values(SHIP_TO).map(([column]) => column);

// ---------- the hash ----------

/**
 * What a person or an import wrote in a document, as a hash: every field of the header and of the
 * lines, those of the tenant too, except what the system or a formula writes (the job
 * `invoicing.recalc` does both without an edit) and the numbers of numbered fields. The rows are read
 * as the system, or a hidden field would change it.
 */
export function documentHash(
  { invoice, line }: Pick<InvoicingTypes, 'invoice' | 'line'>,
  { header, lines }: InvoiceDocument,
): string {
  const written = (type: RecordTypeDef) => {
    const ids = type.fields
      .filter((f) => !isSystemField(type, f) && f.computed == null && f.autoNumber == null)
      .map((f) => f.id);
    return (values: InvoiceDocument['header']['values']) =>
      // An empty field and one that is not there are the same.
      Object.fromEntries(ids.flatMap((id) => (values[id] == null ? [] : [[id, values[id]]])));
  };
  const ofLine = written(line);
  return contentHash({
    header: written(invoice)(header.values),
    lines: lines.map(({ id, values }) => ({ id, values: ofLine(values) })),
  });
}

// ---------- who asks ----------

/**
 * Whom a draft of `actor` can wait for, or null. The retry acts with the rights of the answer, so it
 * is never somebody else than the caller, and never a staff member, whose access ends with the
 * session. An API key is nobody.
 */
export function waiterOf(actor: Actor, given?: PrincipalRef): PrincipalRef | null {
  if ((actor.staffId ?? null) !== null || (given?.staffId ?? null) !== null) return null;
  const { userId } = actor;
  if (given?.kind === 'role') {
    return userId === null && given.roleId !== null
      ? { kind: 'role', userId: null, roleId: given.roleId }
      : null;
  }
  if (userId === null || (given !== undefined && given.userId !== userId)) return null;
  return { kind: 'user', userId, roleId: null };
}

/**
 * Whether the draft waits for this very request: the same command of the same principal, and nobody
 * changed the draft since. Opening the wait raised the version, so the version alone would say no.
 */
export async function asksAgain(
  from: TenantReadTx | TenantDb,
  { id, commandId }: { id: string; commandId: string },
  { hash, principal }: Pick<ProviderPosting, 'hash' | 'principal'>,
): Promise<boolean> {
  if (principal === null) return false;
  const wait = await openWaitOf(from, id);
  return (
    wait !== null &&
    wait.commandId === commandId &&
    wait.contentHash === hash &&
    wait.principal.kind === principal.kind &&
    wait.principal.userId === principal.userId &&
    wait.principal.roleId === principal.roleId
  );
}

// ---------- the company and the question ----------

/** Whether the tax of the company's invoices comes from a provider; false where it has no pack. */
export async function taxedByProvider(db: TenantDb, legalEntityId: string): Promise<boolean> {
  try {
    const { pack } = await requirePack({ db }, legalEntityId, 'invoicing');
    return pack.tax?.engine === 'provider';
  } catch (error) {
    if (error instanceof ValidationError || error instanceof MoneyEntityNotFound) return false;
    throw error;
  }
}

/** An answer that ends is asked for once more, no oftener: a clock may be wrong. */
const QUESTIONS = 2;

/**
 * The provider's tax for a posting; null when it does not answer now. What stands against the
 * document is thrown, with `known`, which was found before: then nobody is asked, because an invoice
 * that cannot be posted must neither cost a question nor wait.
 */
export async function taxForPosting(
  ctx: InvoicingContext,
  input: InvoiceInput,
  known: ComputedInvoice['issues'],
  deps: VatDeps & CountedQuestions,
): Promise<ProviderTaxAnswer | null> {
  if (known.length > 0) {
    const draft = await askTaxProvider(ctx, input, 'draft', deps);
    const more = draft.ok || draft.waiting ? [] : draft.issues;
    throw new ValidationError([...known, ...more]);
  }
  for (let asked = 0; asked < QUESTIONS; asked += 1) {
    const said = await askTaxProvider(ctx, input, 'post', deps);
    if (!said.ok) {
      if (said.waiting) {
        await deps.unanswered?.();
        return null;
      }
      throw new ValidationError(said.issues);
    }
    if (said.pending) throw new Error('a posting asks for the tax');
    const { expiresAt } = said.answer;
    const now = deps.now?.() ?? new Date();
    if (expiresAt === null || Date.parse(expiresAt) > now.getTime()) return said.answer;
  }
  return null;
}
