// The report of a restore run in plain words (QU19.7): counts and ids as the server sends them,
// with names where the caller has them. A part that the server did not send is left out, never
// shown as zero. Everything comes by props (QU19.20); the run page of S09 draws it too.
import { useTranslation } from '@erp/i18n';
import type { ReactNode } from 'react';

/** As many entries of a list as stand open; the others are folded with their number. */
const SHOWN = 10;

type Part = Record<string, unknown>;

const objectOf = (value: unknown): Part | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Part) : null;
const numberOf = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const listOf = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null;

const ACCESS = [
  'membersRemoved',
  'membersNotRestored',
  // Not the server's word: the start's question, for people whose return is not certain.
  'membersMayReturn',
  'membersRestored',
  'rolesLowered',
  'rolesRaised',
  'rolesKeptLive',
  'tenantRolesChanged',
  'invitationsRemoved',
  'sessionsEnded',
] as const;

/** The parts of `access` whose ids are not people to name. */
const UNNAMED = new Set<string>(['invitationsRemoved', 'sessionsEnded']);

export interface RestoreReportProps {
  run: { report: unknown };
  /** The customer's members today. */
  members: readonly { userId: string; name: string }[];
  /** The names of record types by id; a type without one is shown by its short id. */
  typeNames: Readonly<Record<string, string>>;
}

export function RestoreReport({ run, members, typeNames }: RestoreReportProps) {
  const { t } = useTranslation('admin');
  const report = objectOf(run.report) ?? {};
  const tables = objectOf(report.tables);
  const records = objectOf(report.records);
  const keepLive = objectOf(report.keepLive);
  const setAside = numberOf(objectOf(report.outbox)?.setAside);
  const access = objectOf(report.access);
  const objects = objectOf(report.objects);
  const schema = objectOf(report.schema);
  const names = new Map(members.map((m) => [m.userId.toLowerCase(), m.name]));
  const nameOf = (id: string) => names.get(id.toLowerCase()) ?? t('restore.report.formerMember');

  const count = (key: string, n: number) =>
    n === 0 ? t('restore.report.none') : t(`restore.report.${key}`, { count: n });

  const migrations = listOf(schema?.migrationsSince);
  const steps = listOf(schema?.onlineStepsSince);
  const changes =
    migrations === null && steps === null ? null : (migrations?.length ?? 0) + (steps?.length ?? 0);
  const missing = numberOf(objects?.missing);
  const newer = numberOf(objects?.newerKept);

  return (
    <div data-slot="restore-report" className="flex min-w-0 flex-col gap-4 text-sm">
      {tables ? <Tables tables={tables} /> : null}
      {records ? <Records records={records} typeNames={typeNames} /> : null}
      {keepLive ? (
        <Section title={t('restore.report.keptTitle')}>
          <p className="m-0">{count('keepLive', Object.keys(keepLive).length)}</p>
        </Section>
      ) : null}
      {setAside === null ? null : (
        <Section title={t('restore.report.eventsTitle')}>
          <p className="m-0">{count('setAside', setAside)}</p>
        </Section>
      )}
      {access && ACCESS.some((key) => listOf(access[key]) !== null) ? (
        <Section title={t('restore.report.accessTitle')}>
          <dl className="m-0 flex flex-col gap-2">
            {ACCESS.map((key) => {
              const ids = listOf(access[key]);
              if (ids === null) return null;
              return (
                <div key={key} data-access={key}>
                  <dt className="font-semibold">{t(`restore.report.access.${key}`)}</dt>
                  <dd className="m-0">
                    <p className="m-0">{count(key, ids.length)}</p>
                    {UNNAMED.has(key) || ids.length === 0 ? null : (
                      <Folded
                        items={ids.map((id) => ({ key: id, node: nameOf(id) }))}
                        label={t(`restore.report.access.${key}`)}
                      />
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </Section>
      ) : null}
      {objects ? (
        <Section title={t('restore.report.filesTitle')}>
          {objects.checked === false ? (
            <p className="m-0">{t('restore.report.notChecked')}</p>
          ) : missing === null ? null : (
            <p className="m-0" data-slot="files-missing">
              {count('missing', missing)}
            </p>
          )}
          {newer === null ? null : (
            <p className="m-0" data-slot="files-newer">
              {count('newerKept', newer)}
            </p>
          )}
        </Section>
      ) : null}
      {changes === null ? null : (
        <Section title={t('restore.report.schemaTitle')}>
          <p className="m-0">{count('schema', changes)}</p>
        </Section>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="m-0 text-sm font-bold">{title}</h3>
      {children}
    </section>
  );
}

/** A list with its first entries open and the others folded behind their number. */
function Folded({ items, label }: { items: { key: string; node: ReactNode }[]; label: string }) {
  const { t } = useTranslation('admin');
  const rest = items.slice(SHOWN);
  const list = (of: typeof items) => (
    <ul aria-label={label} className="m-0 flex list-none flex-col gap-1 p-0 wrap-anywhere">
      {of.map((item) => (
        <li key={item.key}>{item.node}</li>
      ))}
    </ul>
  );
  return (
    <>
      {list(items.slice(0, SHOWN))}
      {rest.length === 0 ? null : (
        <details>
          <summary className="cursor-pointer max-md:min-h-11 max-md:py-3">
            {t('restore.report.more', { count: rest.length })}
          </summary>
          {list(rest)}
        </details>
      )}
    </>
  );
}

/** The three numbers of a table or of a record type; one that was not sent has no line. */
function Numbers({
  removed,
  added,
  kept,
  counter = false,
}: {
  removed: number | null;
  added: number | null;
  kept: number | null;
  /** Numbers already given: a restore takes none back and keeps the larger one. */
  counter?: boolean;
}) {
  const { t } = useTranslation('admin');
  return (
    <dl className="m-0 flex flex-col">
      {(
        [
          ['removed', removed, counter ? 'counterRemoved' : 'removed'],
          ['added', added, 'added'],
          ['kept', kept, counter ? 'counterKept' : 'kept'],
        ] as const
      ).map(([key, n, words]) =>
        n === null ? null : (
          <div key={key} data-rows={key} className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">
              {t(`restore.report.rowsLabel.${words === 'counterRemoved' ? words : key}`)}
            </dt>
            <dd className="m-0">
              {n === 0 ? t('restore.report.none') : t(`restore.report.${words}`, { count: n })}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

function Tables({ tables }: { tables: Part }) {
  const { t } = useTranslation('admin');
  const rows = Object.keys(tables)
    .sort()
    .map((name) => {
      const of = objectOf(tables[name]) ?? {};
      const removed = numberOf(of.removed);
      const added = numberOf(of.added);
      const kept = numberOf(of.kept);
      const absent = of.absentAtPoint === true;
      const counter = of.kind === 'counter';
      return {
        name,
        changes: absent || (!counter && (removed ?? 0) > 0) || (added ?? 0) > 0,
        empty: !absent && removed === 0 && added === 0 && kept === 0,
        node: (
          <div data-table={name} className="min-w-0 rounded-xl border bg-card p-3">
            <code className="font-semibold wrap-anywhere" dir="ltr">
              {name}
            </code>
            {absent ? <p className="m-0">{t('restore.report.absent')}</p> : null}
            <Numbers removed={removed} added={added} kept={kept} counter={counter} />
          </div>
        ),
      };
    });
  // Where rows go or come back stands first: only the first tables are open.
  const full = [
    ...rows.filter((row) => row.changes),
    ...rows.filter((row) => !row.changes && !row.empty),
  ];
  const empty = rows.filter((row) => row.empty);
  return (
    <Section title={t('restore.report.tablesTitle')}>
      {full.length === 0 ? (
        <p className="m-0">{t('restore.report.none')}</p>
      ) : (
        <Folded
          items={full.map((row) => ({ key: row.name, node: row.node }))}
          label={t('restore.report.tablesTitle')}
        />
      )}
      {empty.length === 0 ? null : (
        <details data-slot="empty-tables">
          <summary className="cursor-pointer max-md:min-h-11 max-md:py-3">
            {t('restore.report.emptyTables', { count: empty.length })}
          </summary>
          <ul className="m-0 list-none p-0 wrap-anywhere" dir="ltr">
            {empty.map((row) => (
              <li key={row.name}>
                <code>{row.name}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function Records({
  records,
  typeNames,
}: {
  records: Part;
  typeNames: RestoreReportProps['typeNames'];
}) {
  const { t } = useTranslation('admin');
  const items = Object.keys(records)
    .sort()
    .map((id) => {
      const of = objectOf(records[id]) ?? {};
      const live = numberOf(of.live);
      const removed = numberOf(of.removed);
      return {
        key: id,
        node: (
          <div data-type={id} className="min-w-0 rounded-xl border bg-card p-3">
            <span className="font-semibold wrap-anywhere">{typeNames[id] ?? id.slice(-8)}</span>
            <Numbers
              removed={removed}
              added={numberOf(of.added)}
              // The server sends no `kept` here: every record of today goes or is in both.
              kept={live === null || removed === null ? null : live - removed}
            />
          </div>
        ),
      };
    });
  return (
    <Section title={t('restore.report.recordsTitle')}>
      {items.length === 0 ? (
        <p className="m-0">{t('restore.report.none')}</p>
      ) : (
        <Folded items={items} label={t('restore.report.recordsTitle')} />
      )}
    </Section>
  );
}
