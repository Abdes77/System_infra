// `assistant`: the caller's own switch of the assistant (docs/design/part-46.md section 3). The
// request path has checked the feature `assistant.core`. Every statement names the request's
// tenant and `t.user.id`; no input names a user. `settingsSet` is refused to a support session,
// whose user is the looked-at one, and to every request that asks for a preview (`previewAsked`):
// nobody switches another person's asking off. Without the feature `assistant.autosave` every save
// is asked: `settingsGet` says so, and "do not ask" is refused, or it would wait unseen until the
// day the feature comes.
import { commitChange } from '@erp/db';
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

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
