// Listens to the statements this process sends to its database (KAS8, KAS10), through the diagnostics
// channels of the driver `postgres`: each with the time from its sending to its last answer, `begin`,
// `commit` and the settings of a transaction included, and the plans that `auto_explain` sends as notices
// when a database is told to (`explainDatabase` of `database.mjs`). Nothing of the driver or of the
// product is changed. The time holds the way there and back, so it is never less than what a statement cost.
import { subscribe, tracingChannel } from 'node:diagnostics_channel';

export interface Heard {
  text: string;
  ms: number;
}
interface Sent {
  query: string;
  /** Null for one that failed before it was sent. */
  sent: number | null;
  complete: number;
}

let statements: Heard[] = [];
let plans: unknown[] = [];
let listener: ((statement: Heard) => void) | null = null;

/** Everything heard since the last call. */
export function heard(): { statements: Heard[]; plans: unknown[] } {
  const all = { statements, plans };
  statements = [];
  plans = [];
  return all;
}
/** Called with each statement when it has ended. */
export function onStatement(then: ((statement: Heard) => void) | null): void {
  listener = then;
}

/** Listens from now on, to every connection of this process. */
export function listen(): void {
  tracingChannel('postgres:query').asyncEnd.subscribe((message) => {
    const { query, sent, complete } = message as Sent;
    const statement = { text: query, ms: complete - (sent ?? Number.NaN) };
    // One without its times would count as nothing.
    if (!Number.isFinite(statement.ms)) throw new Error('a statement without its time');
    statements.push(statement);
    listener?.(statement);
  });
  subscribe('postgres:notice', (message) => {
    const { notice } = message as { notice: { message?: string } };
    const [, plan] = /^duration: [\d.]+ ms\s+plan:\s*(\{[\s\S]*)$/.exec(notice.message ?? '') ?? [];
    if (plan !== undefined) plans.push(JSON.parse(plan));
  });
}
