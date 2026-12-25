// The uniform refusal of the open inbox routes (autobuild/SPEC.md, "Must-close points handed over
// by TINB", item 2; QINB.37, QINB.38). A webhook route is open to the internet, and how it
// refuses must not tell whether the account a body names exists, belongs to a refused tenant or
// to a channel that takes no hooks, or whether only the signature was wrong:
//   - every refusal opens exactly one secret box: the channel's, or, when no channel (or no box)
//     is known, a dummy box sealed once at module load for a nil channel (`openInboxBox`);
//   - every refusal checks one signature (`checkSignature`), with the channel's secret or a dummy;
//   - every refusal is the same answer (`refusal`) and is sent no earlier than
//     `INBOX_REFUSAL_FLOOR_MS` after the request started (`refuseAfterFloor`); a valid request is
//     never delayed (KINB1's 150 ms answer target).
// The test channel's hook uses it now; the Meta route (TINB2S06) and the widget routes (TINB2S18)
// reuse it. `refusalHooks` is the test seam: it can change the floor and observe the work only
// under `APP_ENV=test`.
import { performance } from 'node:perf_hooks';
import { type SecretBox, SecretsUnavailableError } from '../connectors/secret-box.ts';
import { errorResponse } from '../middleware/errors.ts';
import { type ChannelBoxRef, openChannelSecrets, sealChannelSecrets } from './channels/secrets.ts';

/**
 * The least time, in milliseconds, between the start of a request and its refusal. Above the p99
 * of the known path's refusal on the build machine (docs/DECISIONS.md, TINB2S15b).
 */
export const INBOX_REFUSAL_FLOOR_MS = 60;

/** The id of a dummy channel and tenant; never a real one's. */
export const NIL_ID = '00000000-0000-0000-0000-000000000000';

/** The nil channel the dummy box is sealed for. */
const DUMMY_CHANNEL: ChannelBoxRef = {
  id: NIL_ID,
  kind: 'test',
  externalId: 'inbox-refusal-nil-channel',
  settings: {},
};

/**
 * The secret a route checks the signature with when no channel secret is known: the HMAC is
 * computed all the same, and the answer is the refusal whatever it says.
 */
export const DUMMY_SIGNING_SECRET = 'inbox-refusal-dummy-secret-never-valid';

/** What the dummy box holds. */
const DUMMY_SECRETS = { secret: DUMMY_SIGNING_SECRET };

/** The dummy box, sealed at module load; null while the secret keys are missing. */
let dummyBox: SecretBox | null = sealDummy();

function sealDummy(): SecretBox | null {
  try {
    return sealChannelSecrets(NIL_ID, DUMMY_CHANNEL, DUMMY_SECRETS);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return null;
    throw error;
  }
}

/** The work a refusal does, as the seam observes it. */
export type RefusalWork = 'box' | 'hmac';

/** A refusal as the seam observes it: when its request started and when it may be sent. */
export interface RefusalTiming {
  startedAt: number;
  floorMs: number;
  target: number;
}

const isTestEnv = (): boolean => (process.env.APP_ENV ?? '').trim().toLowerCase() === 'test';

function onlyInTests(name: string): void {
  if (!isTestEnv()) throw new Error(`refusalHooks.${name} is set only under APP_ENV=test`);
}

let floorOverride: number | null = null;
let workObserver: ((work: RefusalWork) => void) | null = null;
let refusalObserver: ((timing: RefusalTiming) => void) | null = null;

/**
 * The test seam. `floorMs`: the floor in place of `INBOX_REFUSAL_FLOOR_MS` (null: the constant);
 * the shared inbox test helpers set it to `0`. `onWork` and `onRefusal` observe the work and the
 * timing of each request. Each throws when set outside `APP_ENV=test`, and is ignored there too.
 */
export const refusalHooks = {
  get floorMs(): number | null {
    return floorOverride;
  },
  set floorMs(value: number | null) {
    onlyInTests('floorMs');
    if (value !== null && !(Number.isFinite(value) && value >= 0)) {
      throw new TypeError(
        'refusalHooks.floorMs takes a number of milliseconds, 0 or more, or null',
      );
    }
    floorOverride = value;
  },
  get onWork(): ((work: RefusalWork) => void) | null {
    return workObserver;
  },
  set onWork(observer: ((work: RefusalWork) => void) | null) {
    onlyInTests('onWork');
    workObserver = observer;
  },
  get onRefusal(): ((timing: RefusalTiming) => void) | null {
    return refusalObserver;
  },
  set onRefusal(observer: ((timing: RefusalTiming) => void) | null) {
    onlyInTests('onRefusal');
    refusalObserver = observer;
  },
};

function observeWork(work: RefusalWork): void {
  if (workObserver !== null && isTestEnv()) workObserver(work);
}

/** The floor in force: the constant, or the seam's value under `APP_ENV=test`. */
export function refusalFloorMs(): number {
  return floorOverride !== null && isTestEnv() ? floorOverride : INBOX_REFUSAL_FLOOR_MS;
}

/** The start of a request, for `refuseAfterFloor`: read before its body. */
export function refusalStart(): number {
  return performance.now();
}

/**
 * Opens one secret box: the channel's when a channel with a box is known, else the dummy box,
 * opened the same way. Answers the channel's secrets, or null when no channel or box is known or
 * the box does not open (`SecretsUnavailableError`); any other error is thrown.
 */
export function openInboxBox(
  tenantId: string | null,
  channel: (ChannelBoxRef & { secretBox: unknown }) | null,
): Record<string, string> | null {
  const known =
    tenantId !== null &&
    channel !== null &&
    channel.secretBox !== null &&
    channel.secretBox !== undefined;
  observeWork('box');
  try {
    if (known) return openChannelSecrets(tenantId, channel);
    dummyBox ??= sealDummy();
    openChannelSecrets(NIL_ID, { ...DUMMY_CHANNEL, secretBox: dummyBox });
    return null;
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return null;
    throw error;
  }
}

/**
 * Runs the route's one signature check (an HMAC over the body with the channel's secret or a
 * dummy one), whether or not the account is known.
 */
export async function checkSignature<T>(verify: () => Promise<T> | T): Promise<T> {
  observeWork('hmac');
  return await verify();
}

/** The one refusal of an open inbox route: `401 UNAUTHENTICATED`, the same body every time. */
export function refusal(requestId: string): Response {
  return errorResponse('UNAUTHENTICATED', undefined, requestId);
}

/**
 * The refusal, sent no earlier than the floor after `startedAt` (`refusalStart`). The answer is
 * built before the wait, so every refusal leaves at the same time after its start.
 */
export async function refuseAfterFloor(startedAt: number, requestId: string): Promise<Response> {
  const response = refusal(requestId);
  const floorMs = refusalFloorMs();
  const target = startedAt + floorMs;
  if (refusalObserver !== null && isTestEnv()) refusalObserver({ startedAt, floorMs, target });
  const wait = target - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  // A timer may fire a little early on some platforms: wait out the rest.
  for (let left = target - performance.now(); left > 0; left = target - performance.now()) {
    await new Promise((resolve) => setTimeout(resolve, Math.ceil(left)));
  }
  return response;
}
