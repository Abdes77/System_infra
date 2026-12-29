// What a platform's `live.json` says (Q41.1502, Q41.2202): what the live check found. Pure: the caller
// reads the file, says whether the process is local, and names the version its wire speaks.
import { z } from 'zod';

export type PointState = 'open' | 'confirmed' | 'differs';

export interface LiveFile {
  readonly apiVersion: string;
  readonly checkedOn: string | null;
  readonly everPassed: boolean;
  readonly points: Readonly<Record<string, PointState>>;
  /** The points that are about money. */
  readonly money: readonly string[];
}

export type LiveCheck = 'never' | 'passed' | 'live_check_old' | 'differs';

/**
 * The id of a point: a letter, then letters, digits, `_` and `.`; at most 40 characters and never 6
 * digits in a row, so that neither an account id nor a token fits (the repository is public).
 */
const pointId = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_.]{0,39}$/)
  .refine((id) => !/\d{6}/.test(id));

const fileSchema = z
  .strictObject({
    apiVersion: z.string().min(1),
    checkedOn: z.iso.date().nullable(),
    everPassed: z.boolean(),
    points: z.record(pointId, z.enum(['open', 'confirmed', 'differs'])),
    money: z.array(pointId).min(1),
  })
  .refine((file) => file.money.every((id) => Object.hasOwn(file.points, id)), { path: ['money'] });

/** The name of a member nobody knows, when it is a plain word; anything else could be a value. */
const nameOf = (key: string | undefined): string =>
  key !== undefined && /^[A-Za-z]{1,30}$/.test(key) ? key : 'a further member';

/** Throws an Error whose text names the member (`file`: the value is no object), never its value. */
export function readLive(value: unknown): LiveFile {
  const read = fileSchema.safeParse(value);
  if (!read.success) {
    const issue = read.error.issues[0];
    const member =
      issue?.code === 'unrecognized_keys'
        ? nameOf(issue.keys[0])
        : String(issue?.path[0] ?? 'file');
    throw new Error(`live.json: ${member}: is not what it may be`);
  }
  const { apiVersion, checkedOn, everPassed, points, money } = read.data;
  return Object.freeze({
    apiVersion,
    checkedOn,
    everPassed,
    points: Object.freeze(points),
    money: Object.freeze(money),
  });
}

/** Whether the binding may be registered: in a local environment always, elsewhere only after a live
 *  check that passed once. */
export function mayRegister(live: LiveFile, at: { local: boolean }): boolean {
  return at.local || live.everPassed;
}

/** Whether every money point is confirmed, for the version the wire speaks now. */
export function factsHold(live: LiveFile, wireVersion: string): boolean {
  return (
    live.apiVersion === wireVersion &&
    live.money.length > 0 &&
    live.money.every((id) => live.points[id] === 'confirmed')
  );
}

/**
 * What staff see of the live check (Q41.1512), and the points that are not confirmed, in the file's
 * order. A check that ran and never passed reads `never`, not `passed`.
 */
export function liveCheckOf(
  live: LiveFile,
  wireVersion: string,
): { liveCheck: LiveCheck; openPoints: string[] } {
  const points = Object.entries(live.points);
  const openPoints = points.filter(([, state]) => state !== 'confirmed').map(([id]) => id);
  let liveCheck: LiveCheck = live.everPassed ? 'passed' : 'never';
  if (live.checkedOn === null) liveCheck = 'never';
  else if (points.some(([, state]) => state === 'differs')) liveCheck = 'differs';
  else if (live.apiVersion !== wireVersion) liveCheck = 'live_check_old';
  return { liveCheck, openPoints };
}
