import { recordTypeMoveStateSchema } from '@erp/api-contract-admin';
import { describe, expect, it } from 'vitest';
import { microTimeExists } from '../../src/keyset.ts';
import {
  decodeMoveCursor,
  encodeMoveCursor,
  MOVE_REQUEST_STATES,
  type MoveRequest,
  type MoveRow,
  moveItemOf,
  moveSettingsOf,
} from '../../src/record-type-moves/rules.ts';

const TENANT = '0190a000-0000-7000-8000-000000000001';
const TYPE = '0190a000-0000-7000-8000-000000000002';
const RECORD = '0190a000-0000-7000-8000-000000000003';
const FIELD = '0190a000-0000-7000-8000-000000000004';
const TIME = '2026-12-22T10:11:12.123456Z';

const row = (patch: Partial<MoveRow> = {}): MoveRow => ({
  tenant_id: TENANT,
  tenant_name: 'Acme',
  type_id: TYPE,
  type_key: 'deal',
  state: 'copying',
  live_count: '10',
  counted_at: new Date('2026-12-01T01:00:00.000Z'),
  copied: '4',
  total: '10',
  ddl_pending: true,
  last_error: null,
  window_ms: 250,
  moved_at: null,
  cleaned_at: null,
  requested_at: '2026-12-01T00:00:00Z',
  confirmed_at: null,
  cancel_requested_at: new Date('2026-12-01T03:00:00.000Z'),
  retry_requested_at: null,
  updated_at: new Date('2026-12-02T02:00:00.000Z'),
  ...patch,
});

describe('recordTypeMoves rules', () => {
  it('every state against every request', () => {
    // prepare, confirm, cancel, retry
    const expected = {
      requested: [false, false, true, false],
      flagged: [false, false, true, false],
      planned: [false, false, true, false],
      created: [false, false, true, false],
      copying: [false, false, true, false],
      ready: [false, true, true, false],
      switching: [false, false, false, false],
      moved: [false, false, false, false],
      failed: [false, false, true, true],
      cancelled: [true, false, false, false],
      reverting: [false, false, false, false],
      reverted: [true, false, false, false],
    };
    const requests: MoveRequest[] = ['prepare', 'confirm', 'cancel', 'retry'];
    expect(Object.keys(expected)).toEqual(recordTypeMoveStateSchema.options);
    expect(Object.keys(MOVE_REQUEST_STATES)).toEqual(requests);
    const actual = Object.fromEntries(
      recordTypeMoveStateSchema.options.map((state) => [
        state,
        requests.map((request) => MOVE_REQUEST_STATES[request].includes(state)),
      ]),
    );
    expect(actual).toEqual(expected);
  });

  it('a cursor comes back as it went in, with its microseconds', () => {
    const cursor = { u: TIME, t: TENANT, y: TYPE };
    const text = encodeMoveCursor(cursor);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeMoveCursor(text)).toEqual(cursor);
  });

  it('a text that is no cursor is null', () => {
    const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
    const json = (value: unknown) => b64(JSON.stringify(value));
    const good = { u: TIME, t: TENANT, y: TYPE };
    const texts = [
      '',
      'not base64url!',
      `${json(good)}=`,
      b64('not json'),
      json('text'),
      json(null),
      json([TIME, TENANT, TYPE]),
      json({ t: TENANT, y: TYPE }),
      json({ u: TIME, y: TYPE }),
      json({ u: TIME, t: TENANT }),
      json({ ...good, u: '2026-13-01T00:00:00.000000Z' }),
      json({ ...good, u: '2026-02-30T00:00:00.000000Z' }),
      json({ ...good, u: '0000-01-01T00:00:00.000000Z' }),
      json({ ...good, u: '2026-12-22T10:11:12.123Z' }),
      json({ ...good, u: 5 }),
      json({ ...good, t: 'tenant' }),
      json({ ...good, y: `${TYPE}0` }),
    ];
    for (const text of texts) expect(decodeMoveCursor(text), text).toBeNull();
  });

  it('microTimeExists refuses the year 0000 and accepts the year 0001', () => {
    expect(microTimeExists('0000-01-01T00:00:00.000000Z')).toBe(false);
    expect(microTimeExists('0000-12-31T23:59:59.999999Z')).toBe(false);
    expect(microTimeExists('0001-01-01T00:00:00.000000Z')).toBe(true);
  });

  it('bigint strings become numbers', () => {
    const item = moveItemOf(
      row({ live_count: '3000000000', copied: '3000000000', total: '3000000000' }),
    );
    expect([item.liveCount, item.copied, item.total]).toEqual([3000000000, 3000000000, 3000000000]);
    expect(moveItemOf(row({ live_count: null })).liveCount).toBeNull();
    expect(moveItemOf(row())).toEqual({
      tenantId: TENANT,
      tenantName: 'Acme',
      typeId: TYPE,
      typeKey: 'deal',
      state: 'copying',
      liveCount: 10,
      countedAt: '2026-12-01T01:00:00.000Z',
      copied: 4,
      total: 10,
      ddlPending: true,
      lastError: null,
      windowMs: 250,
      movedAt: null,
      cleanedAt: null,
      requestedAt: '2026-12-01T00:00:00.000Z',
      confirmedAt: null,
      cancelRequestedAt: '2026-12-01T03:00:00.000Z',
      retryRequestedAt: null,
      updatedAt: '2026-12-02T02:00:00.000Z',
    });
  });

  it('last_error passes a code and ids only', () => {
    const of = (last_error: unknown) => moveItemOf(row({ last_error })).lastError;
    const good = { code: 'copy_failed', recordId: RECORD, fieldId: FIELD };
    expect(of(null)).toBeNull();
    expect(of({ ...good, message: 'tenant text' })).toStrictEqual(good);
    expect(of(JSON.stringify(good))).toStrictEqual(good);
    expect(of({ code: 'copy_failed', recordId: 'tenant text', fieldId: 7 })).toStrictEqual({
      code: 'copy_failed',
    });
    for (const value of [
      'tenant text',
      {},
      { recordId: RECORD },
      { code: 7 },
      { code: 'Tenant text' },
      { code: 'a'.repeat(41) },
    ]) {
      expect(of(value)).toStrictEqual({ code: 'unknown' });
    }
  });

  it('settings', () => {
    expect(
      moveSettingsOf({
        auto_switch: true,
        quiet_from: 22,
        quiet_to: 4,
        max_tables_per_database: 200,
        updated_at: new Date('2026-12-02T02:00:00.000Z'),
        updated_by: null,
      }),
    ).toEqual({
      autoSwitch: true,
      quietFrom: 22,
      quietTo: 4,
      maxTablesPerDatabase: 200,
      updatedAt: '2026-12-02T02:00:00.000Z',
      updatedBy: null,
    });
  });
});
