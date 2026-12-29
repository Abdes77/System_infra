// `assistant`: the turns with the assistant and the caller's own switch of it. The request path has
// checked the feature `assistant.core`, the payment stage and the month's AI allowance.
//
// The turns (docs/design/part-46.md 4.2, track TAS1): what stands behind the four procedures is
// `../assistant/turns/work.ts`; here is only who may start one, and in which order it is asked.
// `send` stores and counts nothing before its last refusal, and asks for a conversation or a file by
// the user's id before anything of it is read. A stored turn is never refused for the staff's stop or
// a feature that is gone: `continue` then ends it with what was saved. A support session is the
// looked-at user, and a preview has another access than the user's own, which would end the turn:
// both are refused everywhere. A turn counts once, when its row is new (`countTurn`): towards the
// day of its user and that of the workspace, in both modes of the limits, as the day of `ai.ask` does.
//
// The switch (section 3, track TAS8): every statement names the request's tenant and `t.user.id`; no
// input names a user. `settingsSet` is refused to a support session, whose user is the looked-at one,
// and to every request that asks for a preview (`previewAsked`): nobody switches another person's
// asking off. Without the feature `assistant.autosave` every save is asked: `settingsGet` says so,
// and "do not ask" is refused, or it would wait unseen until the day the feature comes.
import type { schemas } from '@erp/api-contract';
import { fairUseOf } from '@erp/config';
import { commitChange } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { ModelUnavailableError } from '../adapters/model.ts';
import { actorOf, closedFor, digestOf, findAsked, findConversation } from '../ai/conversations.ts';
import { MAX_CONVERSATION_MESSAGES } from '../ai/history.ts';
import { countDailyKey } from '../ai-limit.ts';
import { checkFile } from '../assistant/files/store.ts';
import { assistantMode } from '../assistant/mode.ts';
import { outsideAssistant } from '../assistant/run.ts';
import { assistantText } from '../assistant/text.ts';
import { reportRunError, runCall } from '../assistant/turns/call.ts';
import { type Lease, readTurn, type TurnRow, takeLease } from '../assistant/turns/store.ts';
import {
  cancelAndEnd,
  endLeft,
  showTurn,
  startTurn,
  type WorkDeps,
  workOn,
} from '../assistant/turns/work.ts';
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, type TenantState, tenantContext } from '../middleware/context.ts';
import { stageRefusal } from '../middleware/stage.ts';
import { unstorableText } from '../storable-text.ts';
import { localeOf } from './approvals.ts';
import { answered } from './assistant-files.ts';
import { impl } from './base.ts';

// ---------- the turns ----------

type SendErrors = Parameters<Parameters<typeof impl.assistant.send.handler>[0]>[0]['errors'];

/** What the assistant works with; without one of them no turn starts. */
const PARTS = ['ai.chat', 'ai.history', 'ai.actions'];
const hasParts = ({ features }: Pick<TenantContext, 'features'>): boolean =>
  PARTS.every((key) => features.includes(key));

/** Whether a tenant in this state may use the assistant: what the request path asks, once more. */
const mayWork = (now: TenantState | null | undefined): boolean =>
  now?.status === 'active' &&
  stageRefusal({}, now.billing.stage) === null &&
  now.features.includes('assistant.core') &&
  hasParts(now);

/** The limits of a day (`countTurn`), as the codes of their refusal. */
const DAY_LIMITS = ['user_day', 'tenant_day'] as const satisfies schemas.TurnRefusal[];
type DayLimit = (typeof DAY_LIMITS)[number];

/** How long a turn waits that found three others of its user at work. */
const NO_ROOM_MS = 5_000;

const refusal = (errors: SendErrors, path: string, code: schemas.TurnRefusal | 'invalid') =>
  errors.VALIDATION({ data: { issues: [{ path, code }] } });

/** The caller in their own name, or the refusal. */
function ownContext(errors: SendErrors, context: Parameters<typeof tenantContext>[0]) {
  const t = tenantContext(context);
  if (t.session.supportStaffId || t.actor.staffId) throw refusal(errors, '', 'support_session');
  if (outsideAssistant(t)) throw refusal(errors, '', 'preview');
  return t;
}

/**
 * May the assistant go on now (`TurnDeps.state`)? The answer may be as old as the caches behind it:
 * the mode 5 s, the features 30 s, or as new as a read with `fresh`. The mode is asked on both sides
 * of the features, so that no read of the one makes the other older than that: the first may take 4 s
 * and stands before the features, the second comes from memory unless the features were just read.
 */
async function stateOf(t: TenantContext, o?: { fresh?: boolean }) {
  await assistantMode();
  const featuresOn = mayWork(await t.runtimeNow?.(o));
  return { mode: await assistantMode(), featuresOn };
}

const depsOf = (t: TenantContext): WorkDeps => ({
  run: runCall,
  state: (o) => stateOf(t, o),
  text: async (key) => assistantText(`assistant.turn.${key}`, await localeOf(t)),
});

/** The turn as the caller is given it; one that is `working` waits at least `waitMs`. */
async function shown(
  t: TenantContext,
  row: TurnRow,
  waitMs = 0,
  written?: Parameters<typeof showTurn>[2],
): Promise<schemas.AssistantTurn> {
  const turn = await showTurn(t, row, written);
  if (turn.state !== 'working' || waitMs <= 0) return turn;
  return { ...turn, retryAfterMs: Math.max(waitMs, turn.retryAfterMs ?? 0) };
}

/** One call of the model on a turn whose lease was just given, and what came of it. */
async function worked(
  errors: SendErrors,
  t: TenantContext,
  held: { row: TurnRow; lease: Lease },
  startedAt: number,
): Promise<schemas.AssistantTurn> {
  try {
    const { row, written, retryAfterMs } = await workOn(t, held, startedAt, depsOf(t));
    return await shown(t, row, retryAfterMs, written);
  } catch (error) {
    if (!(error instanceof ModelUnavailableError)) throw error;
    throw errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
  }
}

/**
 * Counts a new turn towards the day of its user and, when that has room, the day of the workspace;
 * answers the limit that has none. `countDailyKey` counts when it is asked, so it is asked once a
 * turn. While its store is down the turn runs all the same: reported once, and not counted.
 */
async function countTurn(t: TenantContext): Promise<DayLimit | null> {
  const { assistantUserDay, assistantTenantDay } = fairUseOf(t.limits);
  const at = new Date();
  try {
    const ofUser = `assistant-user-turns:${t.tenant.id}:${t.user.id}`;
    if (!(await countDailyKey(ofUser, assistantUserDay, at))) return 'user_day';
    const ofTenant = `assistant-turns:${t.tenant.id}`;
    if (!(await countDailyKey(ofTenant, assistantTenantDay, at))) return 'tenant_day';
  } catch (error) {
    reportRunError(t, error);
    return null;
  }
  t.usage?.add('assistant_turns', 1);
  return null;
}

/** The limit of a day that ended the turn before it began. */
const dayLimitOf = ({ state, code }: TurnRow): DayLimit | undefined =>
  state === 'failed' ? DAY_LIMITS.find((limit) => limit === code) : undefined;

/** Whether the caller has sent this turn before; its row goes after a day, its answer stays. */
const isKnown = async (t: TenantContext, turnId: string): Promise<boolean> =>
  (await readTurn(t.db, t.user.id, turnId)) !== null ||
  (await findAsked(t.db, t.user.id, turnId))?.mine === true;

/**
 * Refuses a conversation or a file that is not the caller's, and a conversation that takes no more.
 * The same turn again is answered from what is stored, whatever became of these since: its own answer
 * may have filled the conversation.
 */
async function checkGiven(
  errors: SendErrors,
  t: TenantContext,
  { turnId, conversationId, files = [] }: schemas.AssistantSend,
): Promise<void> {
  if (conversationId !== null) {
    const conversation = await findConversation(t.db, t.user.id, conversationId);
    if (!conversation) throw new NotFoundError('no conversation of this user with that id');
    const closed = await closedFor(t, conversation, digestOf(t));
    const full = conversation.messageCount + 2 > MAX_CONVERSATION_MESSAGES;
    if ((closed || full) && !(await isKnown(t, turnId))) {
      const code = closed ? 'conversation_closed' : 'conversation_full';
      throw refusal(errors, 'conversationId', code);
    }
  }
  if (files.length === 0 || (await isKnown(t, turnId))) return;
  // Looked for only: reading one stores what was read, and a later one may be refused.
  for (const fileId of new Set(files)) await checkFile(t, fileId);
}

// ---------- the switch ----------

interface Settings {
  askBeforeSaving: boolean;
  speakAnswers: boolean;
}
type Row = { ask_before_saving: boolean; speak_answers: boolean };

/** The settings of a user without a row: the column defaults of migration 4600. */
const DEFAULTS: Settings = { askBeforeSaving: true, speakAnswers: false };

const settingsOf = (row: Row | undefined): Settings =>
  row
    ? { askBeforeSaving: row.ask_before_saving, speakAnswers: row.speak_answers }
    : { ...DEFAULTS };

/** Whether the workspace has the feature that lets a save go unasked. */
const mayNotAsk = (t: TenantContext): boolean => t.runtime.features.includes('assistant.autosave');
/** The settings as they count now. */
const counting = (t: TenantContext, settings: Settings): Settings =>
  mayNotAsk(t) ? settings : { ...settings, askBeforeSaving: true };

/** Thrown inside the change when the stored settings already are the asked ones: rolls back. */
class NothingToChange extends Error {
  constructor(readonly settings: Settings) {
    super('the assistant settings are unchanged');
  }
}

export const assistant = {
  send: impl.assistant.send.handler(({ context, input, errors }) =>
    answered(errors, async () => {
      // The request context does not hold when the request arrived.
      const startedAt = Date.now();
      const t = ownContext(errors, context);
      if (!hasParts(t)) throw refusal(errors, '', 'feature_off');
      if ((await assistantMode()) === 'off') throw refusal(errors, '', 'assistant_off');
      if (input.text.trim() === '' && !input.files?.length) throw refusal(errors, 'text', 'empty');
      if (unstorableText(input.text)) throw refusal(errors, 'text', 'invalid');

      await endLeft(t, depsOf(t));
      await checkGiven(errors, t, input);
      const started = await startTurn(t, input, () => countTurn(t));
      if ('answer' in started) return started.answer;
      const { row, lease } = started;
      const spent = dayLimitOf(row);
      if (spent) throw refusal(errors, '', spent);
      if (lease) return worked(errors, t, { row, lease }, startedAt);
      // Never worked on: it found no room.
      return shown(t, row, row.attempts === 0 ? NO_ROOM_MS : 0);
    }),
  ),

  continue: impl.assistant.continue.handler(({ context, input, errors }) =>
    answered(errors, async () => {
      const startedAt = Date.now();
      const t = ownContext(errors, context);
      const taken = await takeLease(t.db, actorOf(t), input.turnId);
      if ('lease' in taken) return worked(errors, t, taken, startedAt);
      const row = await readTurn(t.db, t.user.id, input.turnId);
      if (!row) throw errors.NOT_FOUND();
      return shown(t, row, taken.none === 'room' ? NO_ROOM_MS : 0);
    }),
  ),

  turn: impl.assistant.turn.handler(async ({ context, input, errors }) => {
    const t = ownContext(errors, context);
    const row = await readTurn(t.db, t.user.id, input.turnId);
    if (!row) throw errors.NOT_FOUND();
    return showTurn(t, row);
  }),

  cancel: impl.assistant.cancel.handler(async ({ context, input, errors }) => {
    const t = ownContext(errors, context);
    const row = await cancelAndEnd(t, input.turnId, depsOf(t));
    if (!row) throw errors.NOT_FOUND();
    return showTurn(t, row);
  }),

  settingsGet: impl.assistant.settingsGet.handler(async ({ context }) => {
    const t = tenantContext(context);
    const rows = await t.db.read((tx) =>
      tx.query<Row>(
        `select ask_before_saving, speak_answers from tenant.assistant_settings
          where tenant_id = $1::uuid and user_id = $2::uuid`,
        [tx.tenantId, t.user.id],
      ),
    );
    return counting(t, settingsOf(rows[0]));
  }),

  settingsSet: impl.assistant.settingsSet.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    if (t.actor.staffId || previewAsked(t.headers)) throw errors.FORBIDDEN();
    if (input.askBeforeSaving === false && !mayNotAsk(t)) throw errors.FORBIDDEN();
    try {
      const { after } = await commitChange(t.db, {
        actor: t.actor,
        action: 'assistant.settings',
        object: { kind: 'assistant_settings', id: t.user.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          // Makes the row with its defaults or locks the one there, and answers it: of two sets
          // that arrive together, also two first ones, the second waits here and reads what the
          // first stored, so each keeps the member it does not name.
          const [row] = await tx.query<Row>(
            `insert into tenant.assistant_settings (tenant_id, user_id)
             values ($1::uuid, $2::uuid)
             on conflict (tenant_id, user_id) do update set user_id = excluded.user_id
             returning ask_before_saving, speak_answers`,
            [tx.tenantId, t.user.id],
          );
          const before = settingsOf(row);
          const changed: Partial<Settings> = {};
          for (const key of ['askBeforeSaving', 'speakAnswers'] as const) {
            const value = input[key];
            if (value !== undefined && value !== before[key]) changed[key] = value;
          }
          if (Object.keys(changed).length === 0) throw new NothingToChange(before);
          await tx.query(
            `update tenant.assistant_settings
                set ask_before_saving = coalesce($3::boolean, ask_before_saving),
                    speak_answers = coalesce($4::boolean, speak_answers), updated_at = now()
              where tenant_id = $1::uuid and user_id = $2::uuid`,
            [tx.tenantId, t.user.id, changed.askBeforeSaving ?? null, changed.speakAnswers ?? null],
          );
          return { changed, after: { ...before, ...changed } };
        },
        audit: ({ changed }) => ({ ...changed }),
        events: ({ changed }) => [{ topic: 'assistant.settings', payload: { ...changed } }],
      });
      return counting(t, after);
    } catch (error) {
      if (error instanceof NothingToChange) return counting(t, error.settings);
      throw error;
    }
  }),
};
