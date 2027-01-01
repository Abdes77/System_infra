// The meeting rules and the weekly hours (`tenant.schedule_settings`), bound to the module's own two
// procedures (design part 60, 4.6). Limits, steps and defaults are those of `scheduleRulesSchema` in
// @erp/api-contract, which this package cannot see: packages/server/test/settings-module/
// bound-modules.test.ts holds them equal. What only the server can judge (does it know the zone, is an
// end after its start, do two spans overlap) it refuses itself, at the place of the value.
import { type AnyField, defineBoundModule, defineSetting, f } from '@erp/settings-registry';

const MODULE = 'schedule';
const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
type Weekday = (typeof WEEKDAYS)[number];

type Doc = Readonly<Record<string, unknown>>;
type Span = Doc & { readonly open: string; readonly close: string };
type Weekly = Readonly<Record<Weekday, readonly Span[]>>;
interface Answer {
  readonly rules: Doc & { readonly weekly: Weekly };
  readonly version: number;
}

const byDay = <T>(value: (day: Weekday) => T): Record<Weekday, T> =>
  Object.fromEntries(WEEKDAYS.map((day) => [day, value(day)])) as Record<Weekday, T>;

/** The rule of each setting but the weekly hours. */
const RULES = {
  time_zone: 'timeZone',
  meeting_minutes: 'meetingMinutes',
  slot_step_minutes: 'slotStepMinutes',
  buffer_before_minutes: 'bufferBeforeMinutes',
  buffer_after_minutes: 'bufferAfterMinutes',
  min_lead_hours: 'minLeadHours',
  max_days_ahead: 'maxDaysAhead',
  max_per_day: 'maxPerDay',
} as const;

/** How a span of the form is known again among those that were read, the surest first. */
const SAME: readonly ((span: Span, read: Span, at: number, readAt: number) => boolean)[] = [
  (span, read) => span.open === read.open && span.close === read.close,
  (span, read) => span.open === read.open || span.close === read.close,
  (_span, _read, at, readAt) => at === readAt,
];

/**
 * The spans of a day with the members this browser does not know, each from the span it was read
 * with: one may have been added, taken away or moved since.
 */
function spansWith(spans: readonly Span[], read: readonly Span[]): Span[] {
  const from = new Map<number, number>();
  const taken = new Set<number>();
  for (const same of SAME) {
    spans.forEach((span, at) => {
      if (from.has(at)) return;
      const found = read.findIndex((one, i) => !taken.has(i) && same(span, one, at, i));
      if (found < 0) return;
      from.set(at, found);
      taken.add(found);
    });
  }
  return spans.map((span, at) => ({ ...read[from.get(at) ?? -1], ...span }));
}

const setting = (
  key: string,
  field: AnyField,
  value: unknown,
  labelKey: string,
  helpKey?: string,
) =>
  defineSetting({
    module: MODULE,
    key,
    field,
    default: value,
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: `meetings:settings.${labelKey}`,
    ...(helpKey === undefined ? {} : { helpKey: `meetings:settings.${helpKey}` }),
  });

const whole = (min: number, max: number, step = 1) => f.number({ min, max, step, integer: true });
const spans = f.list(
  f.object({
    open: { labelKey: 'meetings:settings.hours.from', field: f.time() },
    close: { labelKey: 'meetings:settings.hours.to', field: f.time() },
  }),
  { maxItems: 4, itemLabelKey: 'meetings:settings.hours.title' },
);

export const scheduleSettings = defineBoundModule(
  MODULE,
  {
    page: '/settings/scheduling',
    read: {
      procedure: 'schedule.settings.get',
      pick(answer) {
        const { rules, version } = answer as Answer;
        const weekly = byDay((day) =>
          rules.weekly[day].map(({ open, close }) => ({ open, close })),
        );
        const values = Object.entries(RULES).map(([key, rule]) => [key, rules[rule]]);
        return { values: { ...Object.fromEntries(values), weekly }, version };
      },
    },
    write: {
      procedure: 'schedule.settings.set',
      input(values, version, _params, answer) {
        const { rules: read } = answer as Answer;
        const weekly = values.weekly as Weekly;
        return {
          rules: {
            ...read,
            ...Object.fromEntries(Object.entries(RULES).map(([key, rule]) => [rule, values[key]])),
            weekly: {
              ...read.weekly,
              ...byDay((day) => spansWith(weekly[day], read.weekly[day])),
            },
          },
          expectedVersion: version,
        };
      },
      paths: {
        ...Object.fromEntries(Object.entries(RULES).map(([key, rule]) => [key, `rules.${rule}`])),
        weekly: 'rules.weekly',
      },
    },
  },
  [
    setting('time_zone', f.text({ minLength: 1, maxLength: 64 }), 'UTC', 'zone.label'),
    setting('meeting_minutes', whole(10, 480, 5), 60, 'lengths.meeting'),
    setting('slot_step_minutes', whole(5, 240, 5), 30, 'lengths.step'),
    setting('buffer_before_minutes', whole(0, 240, 5), 0, 'lengths.bufferBefore'),
    setting('buffer_after_minutes', whole(0, 240, 5), 30, 'lengths.bufferAfter'),
    setting('min_lead_hours', whole(0, 720), 24, 'limits.notice'),
    setting('max_days_ahead', whole(1, 180), 14, 'limits.ahead'),
    setting(
      'max_per_day',
      f.nullable(whole(1, 50), 'meetings:settings.limits.noLimit'),
      null,
      'limits.perDay',
    ),
    setting(
      'weekly',
      // The names of the days stand in the catalog once, with the cards of the assistant.
      f.object(byDay((day) => ({ labelKey: `assistant:card.${day}`, field: spans }))),
      byDay((day) =>
        day === 'saturday' || day === 'sunday' ? [] : [{ open: '09:00', close: '16:00' }],
      ),
      'hours.title',
      'hours.intro',
    ),
  ],
);
