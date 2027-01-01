// "Yes" in words (docs/design/part-46.md D8, Q46.32; track TAS1): a message that is nothing but a word for
// yes confirms the one change that the server itself has put into one sentence. No model decides it, and
// none is asked: the words are data (`./yes-words.ts`), the answer comes from the catalog.
//
// THE SENTENCE (`sentenceOf`) is made anew whenever it is read, with what the user may see then. Stored
// is only its hash, by the end of the turn that gave it, never by a look: another tab would otherwise
// change what this one shows. There is none when hearing it would not tell what is saved.
//
// A "YES" IS DECIDED FROM ITS OWN ENTRIES of `calls`. The first (`asked`) is stored with the turn: what the
// browser had shown and spoken. The second (`yes`) is written by the transaction that begins the save. So
// a call that was killed is gone on with from the rows: before the save everything is asked again, and
// after its begin the proposal is only finished and its state told, never confirmed a second time.
//
// IN DOUBT NOTHING IS SAVED and the user presses Confirm. That no answer came between, and that no other
// turn of the conversation is at work, is asked under the lock of the conversation, in the transaction
// that begins the save (`ConfirmedBy.also`); the sentence right before it, as the press asks its card.
import { createHash } from 'node:crypto';
import type { schemas } from '@erp/api-contract';
import type { SqlRunner, TenantReadTx } from '@erp/db';
import { confirmProposal, ProposalRefusal } from '../../ai/actions.ts';
import { findAsked } from '../../ai/conversations.ts';
import type { AnswerPart } from '../../ai/parts.ts';
import { isBegun, type ProposalRow, readProposals } from '../../ai/proposals.ts';
import { cardOfProposal, partsNow, showParts } from '../../ai/shown.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { localeOf } from '../../procedures/approvals.ts';
import { textIn } from '../../workflows/render.ts';
import { type ActionCard, STATEMENT_MAX, statementOf } from '../card.ts';
import { resolveName, resolvePerson, twinOf } from '../resolve.ts';
import type { CardRow } from '../rules/index.ts';
import { assistantText, hasAssistantText } from '../text.ts';
import type { CallClock } from './budget.ts';
import { atPoint } from './points.ts';
import { addCalls, type Lease, type NewCall, readTurn, type TurnRow } from './store.ts';
import { isYes } from './yes-words.ts';

type ProposalPart = Extract<AnswerPart, { kind: 'proposal' }>;
type Shown = Extract<ActionCard, { kind: 'card' }>;

// ---------- the sentence ----------

/** What a "yes" would confirm: the proposal, the sentence of now and its hash. */
export interface Said {
  proposalId: string;
  sentence: string;
  hash: string;
}

/** Whether the text stands more than once among `texts`, for somebody who only hears it. */
const isTwice = (text: string, texts: readonly string[]): boolean =>
  texts.filter((each) => twinOf(each) === twinOf(text)).length > 1;

/** Whether each name on the card is that of its id alone. */
async function areOnly(
  ids: unknown,
  { value }: CardRow,
  look: (name: string) => ReturnType<typeof resolvePerson>,
): Promise<boolean> {
  const wanted = [ids ?? []].flat();
  const names = [value ?? []].flat();
  if (wanted.length !== names.length) return false;
  for (const [i, name] of names.entries()) {
    const found = await look(String(name));
    if (found.kind !== 'one' || found.id !== String(wanted[i]).toLowerCase()) return false;
  }
  return true;
}

/** Whether somebody who hears the names of the card knows what would be saved. */
async function tellsWhat(
  ctx: TenantContext,
  row: ProposalRow,
  card: Shown,
  lang: string,
): Promise<boolean> {
  const mayRead = (id: string) => (ctx.policy.types[id] ?? ctx.policy.all)?.read.allow === true;
  const type = ctx.config.recordTypes.find(({ id }) => id === row.typeId);
  if (!type) return false;
  const types = ctx.config.recordTypes
    .filter(({ id }) => mayRead(id))
    .map(({ name }) => textIn(name, lang));
  if (isTwice(textIn(type.name, lang), types)) return false;
  if (row.kind === 'update') {
    const record = card.rows.find(({ labelKey }) => labelKey === 'assistant:card.record');
    const find = (name: string) => resolveName(ctx, type.id, name);
    if (!record || !(await areOnly(row.recordId, record, find))) return false;
  }
  // The rows of the fields stand in the order of the values; every other row has a key of ours.
  const rows = card.rows.filter(({ labelKey }) => labelKey === undefined);
  const values = Object.entries(row.values ?? {});
  if (rows.length !== values.length) return false;
  const labels = type.fields.map(({ name }) => textIn(name, lang));
  for (const [i, [fieldId, value]] of values.entries()) {
    const field = type.fields.find(({ id }) => id === fieldId);
    const shown = rows[i];
    if (!field || !shown || isTwice(textIn(field.name, lang), labels)) return false;
    switch (field.type) {
      case 'text':
      case 'longText':
        // The sentence does not say what goes away.
        if (typeof shown.old === 'string' && shown.old !== '') return false;
        break;
      case 'choice':
      case 'multiChoice': {
        const options = (field.options ?? []).map(({ label }) => textIn(label, lang));
        if ([shown.value ?? []].flat().some((each) => isTwice(String(each), options))) return false;
        break;
      }
      case 'reference':
      case 'multiReference': {
        const find = (name: string) => resolveName(ctx, field.targetTypeId ?? '', name);
        if (!(await areOnly(value, shown, find))) return false;
        break;
      }
      case 'user':
        if (!(await areOnly(value, shown, (name) => resolvePerson(ctx, name)))) return false;
        break;
      case 'orgUnit':
      case 'attachment':
        // Nothing says for certain that a unit or a file is the only one with its name.
        if ([value ?? []].flat().length > 0) return false;
        break;
      default:
    }
  }
  return true;
}

/**
 * The sentence of a proposal as it is now, in the user's language; null when a "yes" cannot confirm it:
 * no create or update of a record, a hidden card, a sentence too long, or one that does not tell which
 * record, person or option is meant or that a text is replaced. The one place that decides it.
 */
export async function sentenceOf(ctx: TenantContext, row: ProposalRow): Promise<Said | null> {
  if (row.kind !== 'create' && row.kind !== 'update') return null;
  const lang = await localeOf(ctx);
  const card = await cardOfProposal(ctx, row);
  if (card.kind === 'hidden') return null;
  const sentence = statementOf(card, lang);
  // The contract counts UTF-16 units, the sentence characters.
  if (sentence === null || sentence.length > STATEMENT_MAX) return null;
  if (!(await tellsWhat(ctx, row, card, lang))) return null;
  const hash = createHash('sha256').update(sentence).digest('hex');
  return { proposalId: row.id, sentence, hash };
}

/** What the end of a turn with these proposals asks: the sentence of its one open proposal. */
export async function sentenceAtEnd(
  ctx: TenantContext,
  proposals: readonly ProposalRow[],
): Promise<Said | null> {
  const [one, ...more] = proposals.filter(
    (row) => row.state === 'proposed' && !isBegun(row) && !row.pastExpiry,
  );
  return one && more.length === 0 ? sentenceOf(ctx, one) : null;
}

/**
 * The sentence that an answer of `turn` is shown with; `parts` are its parts as the user is shown them.
 * Undefined when the change is not open to them any more, and when the sentence of now is not the one
 * the turn has stored: a "yes" would not save it.
 */
export async function statementNow(
  ctx: TenantContext,
  { yesProposalId, yesStatementHash }: TurnRow,
  parts: readonly AnswerPart[],
): Promise<string | undefined> {
  const isShown = proposalsIn(parts).some((p) => p.proposalId === yesProposalId && isOpen(p));
  if (yesProposalId === null || !isShown) return undefined;
  const row = (await readProposals(ctx.db, ctx.user.id, [yesProposalId])).get(yesProposalId);
  const said = row ? await sentenceOf(ctx, row) : null;
  return said?.hash === yesStatementHash ? said?.sentence : undefined;
}

const proposalsIn = (parts: readonly AnswerPart[]): ProposalPart[] =>
  parts.flatMap((part) => (part.kind === 'proposal' ? [part] : []));
const isOpen = ({ state }: ProposalPart): boolean => state === 'proposed';

// ---------- the entries ----------

const YES = 'yes';

/** What the browser said of the answer the user has before them. */
interface Seen {
  lastSeq: number | null;
  /** Left out when nothing was spoken. */
  heardSeq?: number | null;
}

/** The entries a new turn begins with: one for a message that is a "yes", none for any other. */
export async function yesCalls(
  ctx: TenantContext,
  { text, files, lastSeq, spoken }: schemas.AssistantSend,
): Promise<NewCall[]> {
  if (files?.length || !isYes(text, await localeOf(ctx))) return [];
  const input: Seen = {
    lastSeq: lastSeq ?? null,
    ...(spoken ? { heardSeq: spoken.heardSeq } : {}),
  };
  return [{ name: YES, outcome: 'asked', input }];
}

// ---------- the answer ----------

/** The answer to a "yes", from the catalog. */
export interface YesAnswer {
  text: string;
  /** The proposals it speaks of: they stand in it as they are then. */
  about: string[];
  /** The changed sentence, which the next "yes" confirms. */
  said?: Said;
}

/** Thrown inside the transaction that begins the save; never leaves this file. */
class NotAsSeen extends Error {}

const answerIn = (lang: string, key: string, about: readonly string[], said?: Said): YesAnswer => ({
  text: assistantText(`assistant.yes.${key}`, lang),
  about: [...about],
  ...(said ? { said } : {}),
});

/** Why it was not saved; a code without a text of its own is told as one. */
const refusedKey = (code: string): string =>
  hasAssistantText(`assistant.yes.refused.${code}`) ? `refused.${code}` : 'refused.other';

type Runner = SqlRunner & Pick<TenantReadTx, 'tenantId'>;

/** Whether `seq` is the newest message of the conversation and no turn but `row` works in it. */
async function isLastAndAlone(tx: Runner, row: TurnRow, seq: number): Promise<boolean> {
  const [found] = await tx.query<{ last: number | null; busy: boolean }>(
    `select (select max(m.seq) from tenant.ai_messages m
              where m.tenant_id = $1::uuid and m.conversation_id = $2::uuid) as last,
            exists (select from tenant.assistant_turns t
                     where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
                       and t.id <> $3::uuid and t.state = 'working') as busy`,
    [tx.tenantId, row.conversationId, row.id],
  );
  return found !== undefined && found.last === seq && !found.busy;
}

/** An answer of the conversation: the id of its question, and its proposals as they are shown now. */
interface LastAnswer {
  seq: number;
  questionId: string;
  proposals: ProposalPart[];
}

/**
 * The newest answer of the user's conversation and, when that is another one, the answer they had before
 * them (`lastSeq`), the newest first.
 */
async function lastAnswers(
  ctx: TenantContext,
  conversationId: string,
  lastSeq: number | null,
): Promise<LastAnswer[]> {
  const rows = await ctx.db.read((tx) =>
    tx.query<{ seq: number; question_id: string }>(
      `select a.seq, q.id::text as question_id
         from tenant.ai_conversations c
         join tenant.ai_messages a on a.tenant_id = c.tenant_id and a.conversation_id = c.id
         join tenant.ai_messages q
           on q.tenant_id = a.tenant_id and q.conversation_id = a.conversation_id
              and q.seq = a.seq - 1
        where c.tenant_id = $1::uuid and c.id = $2::uuid and c.user_id = $3::uuid
          and a.role = 'assistant'
          and (a.seq = $4::int
               or a.seq = (select max(m.seq) from tenant.ai_messages m
                            where m.tenant_id = c.tenant_id and m.conversation_id = c.id))
        order by a.seq desc`,
      [tx.tenantId, conversationId, ctx.user.id, lastSeq],
    ),
  );
  const answers: LastAnswer[] = [];
  for (const { seq, question_id: questionId } of rows) {
    const asked = await findAsked(ctx.db, ctx.user.id, questionId);
    if (!asked?.mine) continue;
    answers.push({ seq, questionId, proposals: proposalsIn((await partsNow(ctx, asked)).parts) });
  }
  return answers;
}

/**
 * Answers the turn of a message that is a "yes", and saves what it confirms. `model`: it is an ordinary
 * message (no "yes", no change waits, or it was one for an earlier call already). `later`: there is no
 * time to save in this call. Throws `TurnLostError` and what a busy database throws; the turn is then
 * gone on with as any other.
 */
export async function answerYes(
  ctx: TenantContext,
  held: { row: TurnRow; lease: Lease },
  clock: CallClock,
): Promise<YesAnswer | 'model' | 'later'> {
  const { row } = held;
  const mine = row.calls.filter(({ name }) => name === YES);
  const begun = mine.find(({ outcome }) => outcome === 'yes');
  if (begun) return finishBegun(ctx, held, begun.input as { proposalId: string }, clock);
  const asked = mine.find(({ outcome }) => outcome === 'asked');
  const { conversationId } = row;
  if (!asked || row.calls.length > 1 || row.steps > 0 || conversationId === null) return 'model';

  const lang = await localeOf(ctx);
  const seen = asked.input as Seen;
  const { lastSeq } = seen;
  const answers = await lastAnswers(ctx, conversationId, lastSeq);
  const proposals = new Map(
    answers.flatMap((each) => each.proposals.map((p) => [p.proposalId, p] as const)),
  );
  const idsOf = (...states: ProposalPart['state'][]) =>
    [...proposals.values()].flatMap((p) => (states.includes(p.state) ? [p.proposalId] : []));

  const open = idsOf('proposed');
  if (open.length === 0) {
    const unsure = idsOf('running', 'unknown');
    if (unsure.length > 0) return answerIn(lang, 'unknown', unsure);
    // What was saved unasked waited for no "yes": this one answers something the model said.
    const rows = await readProposals(ctx.db, ctx.user.id, idsOf('confirmed'));
    const saved = [...rows.values()].filter(({ decidedBy }) => decidedBy !== 'switch');
    if (saved.length === 0) return 'model';
    return answerIn(
      lang,
      'already',
      saved.map(({ id }) => id),
    );
  }

  const press = answerIn(lang, 'press', open);
  const isHeard = seen.heardSeq === undefined || seen.heardSeq === lastSeq;
  const [last] = answers;
  if (lastSeq === null || last?.seq !== lastSeq || !isHeard || open.length > 1) return press;
  if (!(await ctx.db.read((tx) => isLastAndAlone(tx, row, lastSeq)))) return press;
  const turn = await readTurn(ctx.db, ctx.user.id, last.questionId);
  const [id = ''] = open;
  if (turn?.conversationId !== conversationId || turn.yesProposalId !== id) return press;
  const proposal = (await readProposals(ctx.db, ctx.user.id, [id])).get(id);
  const said = proposal ? await sentenceOf(ctx, proposal) : null;
  if (!said) return press;
  if (said.hash !== turn.yesStatementHash) return answerIn(lang, 'changed', [id], said);

  if (!clock.maySave()) return 'later';
  try {
    await confirmProposal(ctx, id, {
      decidedBy: 'words',
      lease: held.lease,
      // The conversation, this turn and the proposal are locked here.
      async also(tx) {
        if (!(await isLastAndAlone(tx, row, lastSeq))) throw new NotAsSeen();
        const entry: NewCall = { name: YES, outcome: 'yes', input: { proposalId: id } };
        await addCalls(tx, held.lease, [entry], {});
      },
    });
  } catch (error) {
    if (error instanceof NotAsSeen) return press;
    if (!(error instanceof ProposalRefusal)) throw error;
    return answerIn(lang, refusedKey(error.code), [id]);
  }
  await atPoint('yes');
  return answerIn(lang, 'saved', [id]);
}

/**
 * Goes on with a "yes" whose save an earlier call has begun: finishes it with its own command id and
 * tells the state of now. One that is open again is not confirmed from the entry.
 */
async function finishBegun(
  ctx: TenantContext,
  { lease }: { lease: Lease },
  { proposalId }: { proposalId: string },
  clock: CallClock,
): Promise<YesAnswer | 'later'> {
  const row = (await readProposals(ctx.db, ctx.user.id, [proposalId])).get(proposalId);
  if (row?.state === 'running') {
    if (!clock.maySave()) return 'later';
    try {
      await confirmProposal(ctx, proposalId, { decidedBy: 'words', lease, begun: 'before' });
    } catch (error) {
      // Its row says what became of it.
      if (!(error instanceof ProposalRefusal)) throw error;
    }
  }
  const [[part] = []] = await showParts(ctx, [[{ kind: 'proposal', proposalId }]]);
  const lang = await localeOf(ctx);
  const told = (key: string) => answerIn(lang, key, [proposalId]);
  if (part?.kind !== 'proposal') return answerIn(lang, 'unknown', []);
  switch (part.state) {
    case 'confirmed':
      return told('saved');
    case 'proposed':
      return told('press');
    case 'failed':
      return told(refusedKey(part.code ?? ''));
    case 'expired':
      return told('refused.expired');
    case 'dismissed':
      return told('refused.not_open');
    default:
      return told('unknown');
  }
}
