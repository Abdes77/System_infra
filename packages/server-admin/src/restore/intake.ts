// The replay hook `intake.stop` of a tenant restore (docs/design/part-40-core.md section 3;
// autobuild/SPEC.md Q40.111): what becomes of the imports of a customer's data. A restore brings
// the projects, their runs, files, links and ledger back to the restore point (`restore`), while
// the staged rows stay as they are live (`transient`). So no run of that time may go on by itself,
// and nothing staged may be previewed or loaded beside records it was not read for.
//
// Importing this file registers the hook. `engine.ts` imports it, which every way into a restore
// passes: the staff job, `pnpm tenant:restore`, the rehearsal. `REPLAY_REQUIRED` (replay.ts) refuses
// a run without it.
//
// The links go along with the versions of the records. `records.versions.raise` has just given every
// record one new, higher version, so a link would tell of a change nobody made: the next import
// would leave the record alone, and an undo would keep it. A write leaves a row in the history
// (`record_versions`, restored with the records), the raise leaves none, neither this one nor that
// of an earlier restore: so a record without a row above the link's number is as the import left it.
//
// What an import may send to the AI provider (the settings `ai.sends` and `documents.sends`) is never
// loosened by a restore (KR3-11): `before` reads the tenant's own live value of each, `run` puts it
// back when it was the stricter.
// The version of the row is the one the swap gave; `EMPTY_FORMS` left a row wherever there was one.
//
// From `@erp/server` only its two small entries are imported: the restore command loads this file, and
// the whole server would come with it (Stripe's package among it, which writes to stderr).
//
// One statement a table (the links: one a table of records), each naming only the rows it changes, so
// that the swap takes no longer than an update of those rows, and a finished run or a project
// without a preview keeps every column. The rows themselves (`intake_rows`, `intake_keys`) are left
// to the sweep, which deletes those of a `stale` table and of a project that is gone. What was read
// of a document (`intake_documents`, `intake_document_parts`) is deleted here: no `stale` stands on
// it, and a reading would go on from it. That a pasted text is one stands on its source (`read_as`).
import { platformApi, type TenantWriteTx } from '@erp/db';
import { recordTables } from '@erp/records';
import {
  AI_SENDS,
  AI_SENDS_KEY,
  DOCUMENT_SENDS,
  DOCUMENT_SENDS_KEY,
  INTAKE_MODULE,
  intakeSettings,
} from '@erp/server/intake/settings';
import { presetNameOf } from '@erp/server/settings-module/preset';
import { resolveModule } from '@erp/settings-registry';
import { type RestoreReplayHook, registerRestoreReplay } from './replay.ts';

/** The name `REPLAY_REQUIRED` asks for. */
export const INTAKE_STOP = 'intake.stop';
/** The `error_code` of a run a restore ended. */
export const RESTORED = 'restored';

/** The settings a restore never loosens, each with its values from the strictest to the loosest. */
const SENDS: readonly { key: string; levels: readonly string[] }[] = [
  { key: AI_SENDS_KEY, levels: AI_SENDS },
  { key: DOCUMENT_SENDS_KEY, levels: DOCUMENT_SENDS },
];

/** The tenant's own value of one of `SENDS`, null when it has none or one that is not in force. */
interface OwnValue {
  value: string | null;
  updatedBy: string | null;
  updatedAt: Date | string | null;
}

/** By key, one of each of `SENDS`. */
type OwnSends = ReadonlyMap<string, OwnValue>;

async function ownSends(tx: TenantWriteTx): Promise<OwnSends> {
  const rows = await tx.query<{
    key: string;
    value: unknown;
    by: string | null;
    at: Date | string;
  }>(
    `select key, value, updated_by::text as by, updated_at as at from tenant.module_settings
      where tenant_id = $1::uuid and module = $2 and key = any($3::text[])`,
    [tx.tenantId, INTAKE_MODULE, SENDS.map(({ key }) => key)],
  );
  return new Map(
    SENDS.map(({ key, levels }) => {
      const row = rows.find((one) => one.key === key);
      const value = levels.find((level) => level === row?.value) ?? null;
      return [
        key,
        value === null || !row
          ? { value: null, updatedBy: null, updatedAt: null }
          : { value, updatedBy: row.by, updatedAt: row.at },
      ];
    }),
  );
}

/** What is in force for a tenant without a value of its own: its preset's, else the default. */
async function inheritedSends(tenantId: string, key: string): Promise<string> {
  const platform = platformApi();
  const runtime = await platform.tenant_runtime(tenantId);
  if (!runtime) throw new Error('intake.stop: the tenant has no runtime');
  const preset = await platform.module_setting_presets_of(
    await presetNameOf(tenantId, runtime.planKey, platform),
  );
  const { settings } = resolveModule(intakeSettings, {
    preset: preset
      .filter(({ module }) => module === INTAKE_MODULE)
      .map(({ key, value }) => ({ key, value, version: null, updatedAt: null })),
    tenant: [],
  });
  return settings[key]?.value as string;
}

/** Keeps of each setting the stricter of what was in force live and what the restore brought back. */
async function keepSends(tx: TenantWriteTx, before: OwnSends): Promise<void> {
  const after = await ownSends(tx);
  for (const { key, levels } of SENDS) {
    const live = before.get(key) as OwnValue;
    const restored = after.get(key) as OwnValue;
    if (live.value === restored.value) continue;
    // The preset is platform data, which no restore touches: it is the same on both sides.
    const inherited =
      live.value === null || restored.value === null ? await inheritedSends(tx.tenantId, key) : '';
    const level = ({ value }: OwnValue) => levels.indexOf(value ?? inherited);
    if (level(live) >= level(restored)) continue;
    await tx.query(
      `update tenant.module_settings
          set value = $4::jsonb, cleared_at = case when $4::text is null then now() end,
              updated_by = $5::uuid, updated_at = coalesce($6::timestamptz, now())
        where tenant_id = $1::uuid and module = $2 and key = $3`,
      [
        ...[tx.tenantId, INTAKE_MODULE, key],
        live.value && JSON.stringify(live.value),
        ...[live.updatedBy, live.updatedAt],
      ],
    );
  }
}

async function stopIntake(tx: TenantWriteTx, sends: OwnSends): Promise<void> {
  // The projects first, as every writer of the intake.
  await tx.query(
    `update tenant.intake_projects
        set preview_run_id = null, plan_to_ask = '[]'
      where tenant_id = $1::uuid and (preview_run_id is not null or plan_to_ask <> '[]')`,
    [tx.tenantId],
  );
  // The ledger stays as it is, and `batch_import_id` with it: the sweep or the next preview settles
  // its rows from the history, which went back together with the records. It moves their links too:
  // here a write that is not settled is a later one than the link's, as a person's is.
  await tx.query(
    `update tenant.intake_runs
        set state = 'failed', error_code = $2, finished_at = now(), asked_at = null
      where tenant_id = $1::uuid and state in ('queued', 'running', 'paused')`,
    [tx.tenantId, RESTORED],
  );
  // A file whose bytes went after the restore point is found out by the next collect (`file_gone`).
  await tx.query(
    `update tenant.intake_sources set state = 'uploaded'
      where tenant_id = $1::uuid and state = 'staged'`,
    [tx.tenantId],
  );
  await tx.query(
    `update tenant.intake_objects set state = 'stale'
      where tenant_id = $1::uuid and state <> 'stale'`,
    [tx.tenantId],
  );
  for (const table of ['intake_document_parts', 'intake_documents']) {
    await tx.query(`delete from tenant.${table} where tenant_id = $1::uuid`, [tx.tenantId]);
  }
  // A deletion leaves a row in the history too; a link whose record is not there finds none to follow.
  for (const table of recordTables()) {
    await tx.query(
      `update tenant.intake_links l set record_version = r.version
         from ${table} r
        where l.tenant_id = $1::uuid and r.tenant_id = $1::uuid
          and r.id = l.record_id and r.type_id = l.type_id
          and not exists (select 1 from tenant.record_versions v
                           where v.tenant_id = $1::uuid and v.type_id = l.type_id
                             and v.record_id = l.record_id and v.version > l.record_version)`,
      [tx.tenantId],
    );
  }
  await keepSends(tx, sends);
}

export const intakeStop = {
  name: INTAKE_STOP,
  before: ownSends,
  run: (tx, _context, sends) => stopIntake(tx, sends),
} satisfies RestoreReplayHook<OwnSends>;

/** Takes the hook out again (tests): every restore is then refused `replay_missing:intake.stop`. */
export const removeIntakeStop = registerRestoreReplay(intakeStop);
