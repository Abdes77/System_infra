// The one clock of the workflow engine's schedules (docs/design/part-08.md 2.31, 4.5): "now" for
// `workflows.arm` and `workflows.fire` comes from `clockNow()` only, so a test replaces it with
// `setClock` and walks days, time zones and changes of clocks without waiting or fake timers.
// Product code never calls `setClock`.

let override: (() => Date) | null = null;

/** The engine's current time: the test's clock when one is set, else the system's. */
export function clockNow(): Date {
  return override ? new Date(override().getTime()) : new Date();
}

/** Replaces the engine's clock (tests only); null: the system's clock again. */
export function setClock(now: (() => Date) | null): void {
  override = now;
}
