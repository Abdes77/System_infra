// What the parts of a restore's report are drawn with: a section, a list that folds, and ids.
import { useTranslation } from '@erp/i18n';
import type { ReactNode } from 'react';

/** As many entries of a list as stand open; the others are folded with their number. */
const SHOWN = 10;
/** As many ids as are listed; of the others only the number is said. */
const IDS = 200;

const SUMMARY = 'cursor-pointer max-md:min-h-11 max-md:py-3';

/** The short form of an id that has no name here. */
export const shortId = (id: string): string => id.slice(-8);

export function Section({
  title,
  slot,
  children,
}: {
  title: string;
  slot?: string;
  children: ReactNode;
}) {
  return (
    <section data-slot={slot} className="flex min-w-0 flex-col gap-2">
      <h3 className="m-0 text-sm font-bold">{title}</h3>
      {children}
    </section>
  );
}

/** A list with its first entries open and the others folded behind their number. */
export function Folded({
  items,
  label,
}: {
  items: { key: string; node: ReactNode }[];
  label: string;
}) {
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
          <summary className={SUMMARY}>{t('restore.report.more', { count: rest.length })}</summary>
          {list(rest)}
        </details>
      )}
    </>
  );
}

/** The ids of things that have no name here, folded; `total` is how many there are in all. */
export function Ids({
  ids,
  total,
  label,
}: {
  ids: readonly string[];
  total: number | null;
  label: string;
}) {
  const { t } = useTranslation('admin');
  if (ids.length === 0) return null;
  const shown = ids.slice(0, IDS);
  const more = Math.max(total ?? 0, ids.length) - shown.length;
  return (
    <details data-slot="ids">
      <summary className={SUMMARY}>{label}</summary>
      <ul aria-label={label} dir="ltr" className="m-0 list-none p-0 text-start wrap-anywhere">
        {shown.map((id) => (
          <li key={id}>
            <code>{id}</code>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="m-0">{t('restore.report.idsMore', { count: more })}</p> : null}
    </details>
  );
}
