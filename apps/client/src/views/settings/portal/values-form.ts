// The pure parts of the portal's values: what the form holds, what a save sends, whom it signs out
// and what newer stored values do to what was typed.
import type { PortalRead } from './queries';

export type PortalSettings = PortalRead['settings'];

/** The bounds of the contract (`portalSettingsSchema`) and of the title (`PORTAL_TITLE_MAX`). */
export const HOURS_MAX = 720;
export const DAYS_MAX = 90;
export const TITLE_MAX = 100;
/** The days offered when "Stay signed in" is switched on: the server's own default. */
const DAYS_DEFAULT = '30';

/** Numbers as typed. `days` is kept while "Stay signed in" is off, and counts only while it is on. */
export type Values = {
  enabled: boolean;
  title: string;
  hours: string;
  remember: boolean;
  days: string;
};
export type Field = keyof Values;

export type FormState = {
  /** The stored values the form compares against, with the version a save sends. */
  base: PortalRead;
  values: Values;
  /** Newer values were read while something was typed: the form shows what differs from them. */
  conflicted: boolean;
};

export type FormAction =
  | { type: 'change'; values: Partial<Values> }
  /** The stored values were read; those of the version the form has already change nothing. */
  | { type: 'read'; read: PortalRead }
  /** `sent` was stored as `read`; what was typed meanwhile stays. */
  | { type: 'saved'; sent: Values; read: PortalRead };

export const valuesOf = ({ settings }: PortalRead): Values => ({
  enabled: settings.enabled,
  title: settings.title?.en ?? '',
  hours: String(settings.sessionHours),
  remember: settings.rememberDays !== null,
  days: settings.rememberDays === null ? DAYS_DEFAULT : String(settings.rememberDays),
});

export const startForm = (read: PortalRead): FormState => ({
  base: read,
  values: valuesOf(read),
  conflicted: false,
});

/** The fields that hold something else than what is stored. */
export function changedFields(values: Values, stored: Values): Field[] {
  const fields: Field[] = [];
  if (values.enabled !== stored.enabled) fields.push('enabled');
  if (values.title.trim() !== stored.title.trim()) fields.push('title');
  if (values.hours.trim() !== stored.hours) fields.push('hours');
  if (values.remember !== stored.remember) fields.push('remember');
  if (values.remember && stored.remember && values.days.trim() !== stored.days) fields.push('days');
  return fields;
}

/** `stored`, with every field of `values` that was changed since `was`. */
function rebase(values: Values, was: Values, stored: Values): Values {
  const next = { ...stored };
  const keep = <K extends Field>(field: K) => {
    if (values[field] !== was[field]) next[field] = values[field];
  };
  for (const field of Object.keys(stored) as Field[]) keep(field);
  // Days that were typed stay in sight.
  if (values.remember && values.days !== was.days) next.remember = true;
  return next;
}

export function formReducer(state: FormState, action: FormAction): FormState {
  if (action.type === 'change') return { ...state, values: { ...state.values, ...action.values } };
  const { read } = action;
  const stored = valuesOf(read);
  if (action.type === 'saved') {
    return { base: read, values: rebase(state.values, action.sent, stored), conflicted: false };
  }
  if (read.version <= state.base.version) return state;
  const was = valuesOf(state.base);
  const typed = changedFields(state.values, was).length > 0;
  return {
    base: read,
    values: rebase(state.values, was, stored),
    conflicted: state.conflicted || typed,
  };
}

/** The whole number typed, or none when it is no number from 1 to `max`. */
function numberIn(typed: string, max: number): number | undefined {
  const value = /^\d{1,4}$/.test(typed.trim()) ? Number(typed) : 0;
  return value >= 1 && value <= max ? value : undefined;
}

/** The fields a save cannot take as they are, in the order of the form. */
export function invalidFields(values: Values): Field[] {
  const fields: Field[] = [];
  if (values.title.trim().length > TITLE_MAX) fields.push('title');
  if (numberIn(values.hours, HOURS_MAX) === undefined) fields.push('hours');
  if (values.remember && numberIn(values.days, DAYS_MAX) === undefined) fields.push('days');
  return fields;
}

/** What a save sends; the values have no invalid field. A title in other languages stays. */
export function settingsOf(values: Values, { settings }: PortalRead): PortalSettings {
  const title = values.title.trim();
  const kept = settings.title !== null && (settings.title.en ?? '').trim() === title;
  return {
    enabled: values.enabled,
    title: title === '' ? null : kept ? settings.title : { ...settings.title, en: title },
    sessionHours: Number(values.hours),
    rememberDays: values.remember ? Number(values.days) : null,
  };
}

const textsOf = (title: PortalSettings['title']) =>
  title && JSON.stringify(Object.entries(title).sort(([a], [b]) => (a < b ? -1 : 1)));

export const sameSettings = (a: PortalSettings, b: PortalSettings): boolean =>
  a.enabled === b.enabled &&
  a.sessionHours === b.sessionHours &&
  a.rememberDays === b.rememberDays &&
  textsOf(a.title) === textsOf(b.title);

/** Whom a save signs out: the key under `values.signsOut` at the field that does it. */
export type SignsOut = Partial<Record<Field, { key: string; count?: number }>>;

/**
 * A save cuts the open sessions to the new limits, counted from their start; off ends them all. A
 * session with "Stay signed in" follows its days, and the hours when that is no longer offered.
 */
export function signsOut(values: Values, { settings }: PortalRead): SignsOut {
  if (!settings.enabled) return {};
  if (!values.enabled) return { enabled: { key: 'all' } };
  const out: SignsOut = {};
  const hours = numberIn(values.hours, HOURS_MAX);
  const days = numberIn(values.days, DAYS_MAX);
  if (hours !== undefined && hours < settings.sessionHours) {
    out.hours = { key: values.remember ? 'hours' : 'hoursAll', count: hours };
  }
  if (settings.rememberDays === null) return out;
  if (values.remember) {
    if (days !== undefined && days < settings.rememberDays) out.days = { key: 'days', count: days };
  } else if (hours !== undefined && hours < settings.rememberDays * 24) {
    out.remember = { key: 'remember', count: hours };
  }
  return out;
}
