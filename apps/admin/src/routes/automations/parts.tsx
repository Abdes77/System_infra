// The parts of a version as staff read them: each with its name and purpose, and its value shown
// as text (never as markup); and what differs from the version in use, part by part.
import type { AutomationPart, AutomationPartValue } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { PageState } from '../../views/page-parts';
import { differencesQuery } from './queries';

/** Name and purpose of a part: the catalog's, else its key and the purpose the server sends. */
export function usePartNames(automationKey: string, parts: readonly AutomationPart[]) {
  const { t } = useTranslation('admin');
  const entry = (part: string) => `automations.parts.${automationKey.replaceAll('.', '_')}.${part}`;
  return {
    name: (part: string): string => t(`${entry(part)}.name`, { defaultValue: part }),
    purpose: (part: string): string =>
      t(`${entry(part)}.purpose`, {
        defaultValue: parts.find((p) => p.key === part)?.purpose ?? '',
      }),
  };
}

function Value({ value }: { value: AutomationPartValue }) {
  const { t, i18n } = useTranslation('admin');
  const muted = (words: string) => <p className="m-0 text-sm text-muted-foreground">{words}</p>;
  if (typeof value === 'boolean') {
    return <p className="m-0 text-sm">{t(`automations.detail.${value ? 'yes' : 'no'}`)}</p>;
  }
  if (typeof value === 'number') {
    return (
      <p className="m-0 text-sm">
        {value.toLocaleString(i18n.language, { maximumFractionDigits: 20 })}
      </p>
    );
  }
  if (typeof value === 'string') {
    if (value === '') return muted(t('automations.detail.emptyText'));
    return <p className="m-0 text-sm whitespace-pre-wrap wrap-anywhere">{value}</p>;
  }
  if (value.length === 0) return muted(t('automations.detail.emptyList'));
  return (
    <ul className="m-0 flex list-disc flex-col gap-1 ps-5 text-sm">
      {value.map((item, at) => (
        <li key={at} className="whitespace-pre-wrap wrap-anywhere">
          {item}
        </li>
      ))}
    </ul>
  );
}

const CARD = 'flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4';

/** Every part of the content, in the order of this build; what it does not know comes last. */
export function Parts({
  automationKey,
  parts,
  content,
}: {
  automationKey: string;
  parts: readonly AutomationPart[];
  content: Record<string, AutomationPartValue>;
}) {
  const { t } = useTranslation('admin');
  const names = usePartNames(automationKey, parts);
  const known = parts.map((p) => p.key).filter((key) => Object.hasOwn(content, key));
  const keys = [...known, ...Object.keys(content).filter((key) => !known.includes(key))];
  return (
    <section aria-labelledby="version-parts" data-slot="version-parts" className={CARD}>
      <h2 id="version-parts" className="m-0 text-base font-bold">
        {t('automations.detail.parts')}
      </h2>
      {keys.length === 0 ? <p className="m-0 text-sm">{t('automations.detail.noParts')}</p> : null}
      {keys.map((key) => (
        <div key={key} data-part={key} className="flex min-w-0 flex-col gap-1">
          <h3 className="m-0 text-sm font-semibold">{names.name(key)}</h3>
          {names.purpose(key) ? (
            <p className="m-0 text-[13px] text-muted-foreground">{names.purpose(key)}</p>
          ) : null}
          <Value value={content[key] as AutomationPartValue} />
        </div>
      ))}
    </section>
  );
}

export function Differences({
  automationKey,
  number,
  inUse,
  parts,
}: {
  automationKey: string;
  number: number;
  inUse: number | null;
  parts: readonly AutomationPart[];
}) {
  const { t } = useTranslation('admin');
  return (
    <section aria-labelledby="version-differences" data-slot="version-differences" className={CARD}>
      <h2 id="version-differences" className="m-0 text-base font-bold">
        {t('automations.differ.title')}
      </h2>
      {inUse === null ? (
        <p className="m-0 text-sm">{t('automations.differ.noneInUse')}</p>
      ) : (
        <Changes automationKey={automationKey} number={number} parts={parts} />
      )}
    </section>
  );
}

function Changes({
  automationKey,
  number,
  parts,
}: {
  automationKey: string;
  number: number;
  parts: readonly AutomationPart[];
}) {
  const { t } = useTranslation('admin');
  const names = usePartNames(automationKey, parts);
  const query = useQuery(differencesQuery(automationKey, number));
  return (
    <PageState
      query={query}
      loading={t('automations.differ.loading')}
      failed={t('automations.differ.failed')}
    >
      {({ comparable, changes, against }) =>
        !comparable ? (
          <p className="m-0 text-sm">{t('automations.differ.otherParts')}</p>
        ) : changes.length === 0 ? (
          <p className="m-0 text-sm">{t('automations.differ.none')}</p>
        ) : (
          changes.map((change) => (
            <div key={change.part} data-change={change.part} className="flex flex-col gap-2">
              <h3 className="m-0 text-sm font-semibold">{names.name(change.part)}</h3>
              <div className="grid min-w-0 gap-3 md:grid-cols-2">
                {(
                  [
                    ['before', against, change.before],
                    ['after', number, change.after],
                  ] as const
                ).map(([side, of, value]) => (
                  <div
                    key={side}
                    data-side={side}
                    className="flex min-w-0 flex-col gap-1 rounded-lg border bg-background p-3"
                  >
                    <p className="m-0 text-xs font-bold text-muted-foreground">
                      {t(`automations.differ.${side}`, { number: of })}
                    </p>
                    <Value value={value} />
                  </div>
                ))}
              </div>
            </div>
          ))
        )
      }
    </PageState>
  );
}
