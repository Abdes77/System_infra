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

/**
 * The catalog key (in `meetings`) of a refused connect or disconnect; null when the refusal names
 * no cause, so it is not known what was done and the state has to be read.
 */
export function calendlyRefusalKey(error: unknown): string | null {
  const { code, data } = (error ?? {}) as { code?: string; data?: { reason?: unknown } };
  if (!namesCause(code)) return null;
  if (code === 'NOT_FOUND') return 'settings.calendly.error.NOT_FOUND';
  if (code === 'CONFLICT' && data?.reason === 'schedule_calendly_connected') {
    return 'settings.calendly.error.schedule_calendly_connected';
  }
  if (code === 'VALIDATION') {
    const known = issuesOf(error).find((issue) => CODES.includes(issue.code));
    return `settings.calendly.error.${known?.code ?? 'general'}`;
  }
  return refusalTextKey(code);
}
