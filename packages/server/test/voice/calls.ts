// Calls of `voice.*` through the app, for the tests of listening and speaking (TAS3S03b, TAS3S04):
// sending one, what it used, the seconds stored for a person's day and the month's sum.
import { expect, vi } from 'vitest';
import { heldConn } from '../../../db/test/held-conn.ts';
import * as speech from '../../src/adapters/speech.ts';
import { createSupportSession } from '../../src/auth/index.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { testApp } from '../../src/testing.ts';
import { redeemedSupportHandoff } from '../notifications/plain.ts';
import type { Member, Workspace } from '../procedures/support.ts';

export interface Refusal {
  code: string;
  data?: { issues?: unknown; reason?: string; key?: string; used?: number; limit?: number };
}
export interface Result<T> {
  status: number;
  data: T;
}
type App = ReturnType<typeof testApp>;
export type Sender = Pick<Member, 'session'> | null;
export interface SendOptions {
  app?: App;
  headers?: object;
  signal?: AbortSignal;
}

/** The limit key of a person's day. */
export const DAY_LIMIT = 'voice.user_day_seconds';

export async function sendVoice<T>(
  name: 'transcribe' | 'speak' | 'recordingList' | 'recordingRemove',
  { host }: Workspace,
  m: Sender,
  input: unknown,
  o: SendOptions & { app: App },
): Promise<Result<T>> {
  const res = await o.app.fetch(
    new Request(`https://${host}/api/rpc/voice/${name}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(m ? { cookie: m.session.cookie } : {}),
        ...o.headers,
      },
      body: JSON.stringify({ json: input }),
      ...(o.signal ? { signal: o.signal } : {}),
    }),
  );
  return { status: res.status, data: ((await res.json()) as { json: T }).json };
}

/** Has the server use this provider until the mocks are restored. */
export const withProvider = (provider: Partial<speech.SpeechAdapter>): void => {
  const notAsked = () => Promise.reject(new Error('not asked here'));
  vi.spyOn(speech, 'speechAdapter').mockReturnValue({
    transcribe: notAsked,
    speak: notAsked,
    ...provider,
  });
};

/** The one issue of a `VALIDATION`. */
export async function issue(sent: Promise<Result<Refusal>>): Promise<unknown> {
  const { status, data } = await sent;
  expect({ status, code: data.code }, JSON.stringify(data)).toEqual({
    status: 422,
    code: 'VALIDATION',
  });
  const issues = data.data?.issues as unknown[];
  expect(issues).toHaveLength(1);
  return issues[0];
}

/** The usage written by the requests of the apps made here, by metric. */
export function usageNotes() {
  let used: Record<string, number> = {};
  return {
    /** A fresh app: it reads the workspace's limits and features again. */
    app: () =>
      testApp({
        usage: async (batch) => {
          for (const { metric, value } of batch) used[metric] = (used[metric] ?? 0) + value;
        },
      }),
    /** What speech counted, without the other metrics of a request. */
    voiceUsed: () =>
      Object.fromEntries(Object.entries(used).filter(([metric]) => metric.includes('voice'))),
    clear: () => {
      used = {};
    },
  };
}

/** Kept open between the cases, which all read or clear the counters. */
const platform = heldConn('migrator', 'platform');

/** The seconds stored for a person today; 0 without a row. */
export async function storedSeconds(m: { userId: string }, tenantId: string): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  const rows = await platform.run((c) =>
    c.query('select value from auth.verification where identifier = $1', [
      `rate-limit:voice-seconds:${tenantId}:${m.userId}:${day}`,
    ]),
  );
  return Number(rows[0]?.value ?? 0);
}
export const forgetSeconds = (tenantId: string) =>
  platform.run((c) =>
    c.query('delete from auth.verification where identifier like $1', [
      `rate-limit:voice-seconds:${tenantId}:%`,
    ]),
  );

/** The seconds of speech this month so far; null: no usage at all. Answers what was set before. */
export const setMonthSeconds = (monthSum: number | null) =>
  setQuotaUsage(
    quotaUsageCache({
      read: async () =>
        monthSum === null
          ? []
          : [
              {
                metric: 'voice_seconds',
                latest: 0,
                latestDay: new Date().toISOString().slice(0, 10),
                monthSum,
              },
            ],
    }),
  );

/** A support session of the staff in the name of this member. */
export async function supportSender(
  m: Member,
  tenantId: string,
): Promise<{ session: Member['session'] }> {
  const handoff = await redeemedSupportHandoff(m.userId, tenantId);
  const support = await createSupportSession(m.userId, tenantId, handoff.id, handoff.staffId);
  return { session: { ...m.session, cookie: support.setCookie.split(';')[0] as string } };
}
