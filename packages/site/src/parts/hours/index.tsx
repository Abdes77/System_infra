// When the company is open, as a table. It says nothing of the present moment: there is no clock.
import type { ReactNode } from 'react';
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { textField } from '../../fields.ts';
import { definePart } from '../../part.ts';
import { CatalogText, type KitInput, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { type SiteTextKey, siteText } from '../../text.ts';
import { currentProfile } from '../profile.ts';
import { type Days, daysField, type Period, type Run, runsOf } from './days.ts';
import { css } from './style.ts';

export type HoursContent = { title: Text; days: Days; note: Text | null };

const DAY_NAMES: readonly SiteTextKey[] = [
  'hours.monday',
  'hours.tuesday',
  'hours.wednesday',
  'hours.thursday',
  'hours.friday',
  'hours.saturday',
  'hours.sunday',
];

function DayNames({ input, run }: { input: KitInput; run: Run }): ReactNode {
  const { first, last, count } = run;
  const name = (day: number) => DAY_NAMES[day] as SiteTextKey;
  if (count === 1) return <CatalogText input={input} name={name(first)} />;
  if (count === DAY_NAMES.length) return <CatalogText input={input} name="hours.everyDay" />;
  const said = (day: number) => siteText(name(day), input.language).text;
  const values = { from: said(first), to: said(last) };
  return (
    <CatalogText
      input={input}
      name={count === 2 ? 'hours.twoDays' : 'hours.days'}
      values={values}
    />
  );
}

/** `24:00` is no time in HTML, so the element says midnight beside it. */
const Time = ({ at }: { at: string }): ReactNode =>
  at === '24:00' ? <time dateTime="00:00">{at}</time> : <time>{at}</time>;

function Periods({ input, day }: { input: KitInput; day: readonly Period[] }): ReactNode {
  if (day.length === 0) return <CatalogText input={input} name="hours.closed" />;
  return day.map(({ from, to }) => (
    <div key={from}>
      <CatalogText
        input={input}
        name="hours.period"
        values={{ from: <Time at={from} />, to: <Time at={to} /> }}
      />
    </div>
  ));
}

export const hours = definePart<HoursContent>({
  key: 'hours',
  feature: null,
  entitlement: null,
  // `table` has a row for each day; `compact` one for days in a row with the same hours.
  variants: ['table', 'compact'],
  schema: z.strictObject({
    title: textField(120),
    days: daysField(),
    note: textField(300).nullable(),
  }),
  data: ['profile.current'],
  script: null,
  css,
  render({ content, variant, data, ...input }) {
    const days = currentProfile(data).hours ?? content.days;
    const compact = variant === 'compact';
    const rows = compact ? runsOf(days) : days.map((_, i) => ({ first: i, last: i, count: 1 }));
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        <div className={compact ? 'times on-surface' : 'times'}>
          <table>
            <tbody>
              {rows.map((run) => (
                <tr key={run.first}>
                  <th scope="row">
                    <DayNames input={input} run={run} />
                  </th>
                  <td>
                    <Periods input={input} day={days[run.first] ?? []} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shownText(input, content.note) && (
            <p className="note">
              <T input={input} text={content.note} />
            </p>
          )}
        </div>
      </>
    );
  },
});
