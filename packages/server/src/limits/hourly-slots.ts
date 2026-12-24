// A limit of so many per hour for something a person starts by hand, such as the test call of a
// connection. The count is the larger of what is recorded and what this process started itself.

const HOUR_MS = 3_600_000;

/**
 * What this process started in the last hour, by slot. A caller takes its place here in the same
 * synchronous turn as its check, so calls of one slot sent at the same moment cannot all pass a
 * count that none of them has added to yet. (What is recorded still decides across processes; the
 * record is written after the call.) One map for every caller: a slot names the tenant and the
 * thing it limits, by ids that are unique over all kinds of thing.
 */
const started = new Map<string, number[]>();

/**
 * Takes a place in `slot`, or answers false when `max` of the last hour are taken already:
 * `recorded` is how many the database holds for that hour.
 */
export function takeHourlySlot(
  slot: string,
  recorded: number,
  max: number,
  now = Date.now(),
): boolean {
  const recent = (started.get(slot) ?? []).filter((at) => now - at < HOUR_MS);
  if (Math.max(recorded, recent.length) >= max) {
    if (recent.length === 0) started.delete(slot);
    else started.set(slot, recent);
    return false;
  }
  recent.push(now);
  started.set(slot, recent);
  if (started.size > 10_000) {
    for (const [key, times] of started) {
      if (times.every((at) => now - at >= HOUR_MS)) started.delete(key);
    }
  }
  return true;
}
