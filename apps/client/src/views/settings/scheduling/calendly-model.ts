// The pure part of the Calendly section of Settings, Scheduling (TUI17S15b, QU17.24): who may read
// the connections, which of them can be chosen and what a refused change says.
import { issuesOf, namesCause, refusalTextKey } from './model';

/** The key of the connector type `calendly`. */
const CONNECTOR = 'calendly';

/** Whether `connections.list` answers this member: its feature and its grant. */
export const mayListConnections = (me: {
  features: readonly string[];
  grants: { 'config.edit.workflows'?: boolean };
}): boolean =>
  me.features.includes('connectors.core') && me.grants['config.edit.workflows'] === true;

/** The Calendly connections that can be chosen, and whether there is one that is switched off. */
export function calendlyConnections<C extends { connector: string; status: string }>(
  items: readonly C[],
): { active: C[]; inactive: boolean } {
  const own = items.filter((c) => c.connector === CONNECTOR);
  const active = own.filter((c) => c.status === 'active');
  return { active, inactive: own.length > active.length };
}

/** The `VALIDATION` codes of a connect or disconnect that have a text of their own. */
const CODES = ['schedule_calendly_call_failed', 'secrets_unavailable', 'feature_off'];

const ALREADY = 'settings.calendly.error.schedule_calendly_connected';

/** What a change wants: the id of the connection to connect through, or null to disconnect. */
export type Wanted = string | null;

/**
 * The catalog key (in `meetings`) of a refused connect or disconnect; null when the refusal does
 * not say how it stands (no answer, or connected already), so the state has to be read.
 */
export function calendlyRefusalKey(error: unknown, wanted: Wanted): string | null {
  const { code } = (error ?? {}) as { code?: string };
  if (!namesCause(code) || code === 'CONFLICT') return null;
  // A disconnect names no connection: only a feature switched off meanwhile answers this.
  if (code === 'NOT_FOUND') {
    return `settings.calendly.error.${wanted === null ? 'feature_off' : 'NOT_FOUND'}`;
  }
  if (code === 'VALIDATION') {
    const known = issuesOf(error).find((issue) => CODES.includes(issue.code));
    return `settings.calendly.error.${known?.code ?? 'general'}`;
  }
  return refusalTextKey(code);
}

/**
 * What to say once the state was read after such a refusal (`state` null: it could not be read);
 * null when what was wanted holds, also when an earlier try without an answer did it.
 */
export function keyAfterRead(
  error: unknown,
  wanted: Wanted,
  state: { connected: boolean; connectionId: string | null } | null,
): string | null {
  const { code, data } = (error ?? {}) as { code?: string; data?: { reason?: unknown } };
  if (state && (wanted === null ? !state.connected : state.connectionId === wanted)) return null;
  // Connected through another connection: somebody else was first.
  if (wanted !== null && state?.connected) return ALREADY;
  if (code === 'CONFLICT') {
    const unread = state === null && data?.reason === 'schedule_calendly_connected';
    return unread ? ALREADY : 'settings.calendly.error.general';
  }
  return refusalTextKey(code);
}
