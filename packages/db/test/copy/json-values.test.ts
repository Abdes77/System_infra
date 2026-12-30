// JSON through a move, on the connections the runner opens itself (order 432: one JSON encoding,
// json-types.ts). A `jsonb` value arrives as it is, neither encoded twice nor as a JSON string, on
// each way a row takes: the bulk copy, a round, the repair of the window. The cursor and the stats
// of the move are objects at each of its steps. A move between databases of this file.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { type MoveDeps, runMove } from '../../src/copy/index.ts';
import { openCopySide, openPlatformLane, withOwner } from '../../src/copy/open.ts';
import { readTenant, writeTenant } from '../../src/copy/session.ts';
import { newId } from '../../src/id.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { cellsOf, createJsonTable, expectedCells } from '../json-table.ts';
import { FAST, moveOf, plantMove, scratchMulti, setMove } from './kit.ts';

const multi = scratchMulti('json');

/** Each value as SQL gives it, and what both sides hold: `jsonb_typeof` and the text. */
const VALUES: Record<string, { given: string | null; type: string | null; text: string | null }> = {
  object: {
    given: '{"a": 1.10, "b": {"c": "x \\"y\\" \\\\"}, "d": null, "e": 12345678901234567890}',
    type: 'object',
    text: '{"a": 1.10, "b": {"c": "x \\"y\\" \\\\"}, "d": null, "e": 12345678901234567890}',
  },
  array: { given: '[1, "å", null, {"a": []}]', type: 'array', text: '[1, "å", null, {"a": []}]' },
  string: { given: '"abc"', type: 'string', text: '"abc"' },
  // A row of the old encoding: a move does not repair it, and does not encode it once more.
  'string that holds JSON': {
    given: '"{\\"a\\": 1}"',
    type: 'string',
    text: '"{\\"a\\": 1}"',
  },
  'string null': { given: '"null"', type: 'string', text: '"null"' },
  number: { given: '-12.50', type: 'number', text: '-12.50' },
  boolean: { given: 'true', type: 'boolean', text: 'true' },
  'JSON null': { given: 'null', type: 'null', text: 'null' },
  'SQL null': { given: null, type: null, text: null },
};

type Held = Record<string, { type: string | null; text: string | null }>;
const expected = (...ways: string[]): Held =>
  Object.fromEntries(
    ways.flatMap((way) =>
      Object.entries(VALUES).map(([name, { type, text }]) => [`${way}: ${name}`, { type, text }]),
    ),
  );

const lanes: Partial<Record<'main' | 'b', SqlRunner>> = {};
const lane = (id: 'main' | 'b'): SqlRunner => {
  lanes[id] ??= platformRunner(multi[id].connect());
  return lanes[id];
};

/** One row per value, written on one side alone and named after the way it is to take. */
const add = (id: 'main' | 'b', tenantId: string, way: string) =>
  writeTenant(lane(id), tenantId, async (tx) => {
    for (const [name, { given }] of Object.entries(VALUES)) {
      await tx.query(
        `insert into tenant.command_log (tenant_id, command_id, action, object_kind, object_id, result)
         values ($1::uuid, $2::uuid, 'json', 'kind', $3, $4::text::jsonb)`,
        [tenantId, newId(), `${way}: ${name}`, given],
      );
    }
  });

const held = (id: 'main' | 'b', tenantId: string): Promise<Held> =>
  readTenant(lane(id), tenantId, async (tx) => {
    const rows = await tx.query<{ name: string; type: string | null; text: string | null }>(
      `select object_id as name, jsonb_typeof(result) as type, result::text as text
         from tenant.command_log where tenant_id = $1::uuid and action = 'json'`,
      [tenantId],
    );
    return Object.fromEntries(rows.map(({ name, type, text }) => [name, { type, text }]));
  });

describe('the JSON of a move', () => {
  it('every value arrives with its type and text, and the cursor and stats stay objects', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const platform = platformRunner(multi.platform.connect());
    const lines: string[] = [];
    /** One unit of the move; then the types of what it stored, by the database. */
    const turn = async (deps: MoveDeps = {}) => {
      const run = await runMove(moveId, {
        env: multi.env,
        wait: false,
        throttle: FAST,
        log: (line) => lines.push(line),
        sleep: async () => {},
        rebuildPointers: async () => {},
        hooks: [{ name: 'json', afterSwitch() {} }],
        ...deps,
      });
      expect(run).toMatchObject({ error: null, refusals: [], ended: null });
      const [types] = await platform.query(
        `select jsonb_typeof(cursor) as cursor, jsonb_typeof(cursor -> 'copy') as copy,
                jsonb_typeof(cursor -> 'copy' -> 'progress') as progress,
                jsonb_typeof(stats) as stats, jsonb_typeof(stats -> 'hooks') as hooks,
                jsonb_typeof(stats -> 'tablesDone') as done
           from platform.tenant_moves where id = $1::uuid`,
        [moveId],
      );
      return { state: run.state, types };
    };

    await add('main', tenantId, 'bulk');
    const seen = [await turn()];
    // One table a turn: the place of the bulk copy is stored and read back in between.
    for (let n = 0; n < 3; n++) seen.push(await turn({ sliceMs: 0 }));
    expect(seen.at(-1)).toEqual({
      state: 'copying',
      types: {
        cursor: 'object',
        copy: 'object',
        progress: 'object',
        stats: 'object',
        hooks: null,
        done: 'number',
      },
    });
    for (let n = 0; n < 10 && seen.at(-1)?.state !== 'ready'; n++) seen.push(await turn());
    expect(await held('b', tenantId)).toEqual(expected('bulk'));

    // The next round brings the rows of now.
    await add('main', tenantId, 'round');
    // The window's check brings what no round sees: rows from before the copy, by their time.
    await add('main', tenantId, 'repair');
    await writeTenant(lane('main'), tenantId, (tx) =>
      tx.query(
        `update tenant.command_log set created_at = now() - interval '1 day'
          where tenant_id = $1::uuid and object_id like 'repair: %'`,
        [tenantId],
      ),
    );
    await setMove(multi.env, moveId, 'notice_hours = 0, window_at = now()');
    for (let n = 0; n < 5 && seen.at(-1)?.state !== 'switched'; n++) seen.push(await turn());

    const verified = lines.find((line) => line.startsWith('db.move_verified ')) ?? '';
    expect(JSON.parse(verified.slice('db.move_verified '.length)).repaired).toEqual([
      'tenant.command_log',
    ]);
    expect(await held('b', tenantId)).toEqual(expected('bulk', 'round', 'repair'));
    expect(await held('main', tenantId)).toEqual(expected('bulk', 'round', 'repair'));
    for (const { types } of seen) {
      expect(types).toMatchObject({ cursor: 'object', stats: 'object' });
    }
    expect(seen.at(-1)).toMatchObject({
      state: 'switched',
      types: { copy: 'object', stats: 'object', hooks: 'object', done: 'number' },
    });
    const { cursor, stats } = await moveOf(multi.env, moveId);
    expect(cursor.copy).toMatchObject({ copied: true, from: expect.stringMatching(/^\d+$/) });
    expect(stats).toMatchObject({ hooks: { json: 'done' }, sourceMoved: true, queueRebuilt: true });
  });

  it('each connection a move opens stores a JSON parameter as every other one does', async () => {
    await createJsonTable(multi.platform.name);
    await createJsonTable(multi.b.name);
    const platform = await openPlatformLane(multi.env);
    const side = await openCopySide('b', multi.env, 1);
    try {
      expect(await cellsOf((fn) => fn(platform.runner))).toEqual(expectedCells());
      expect(await cellsOf((fn) => fn(side.lanes[0] as SqlRunner))).toEqual(expectedCells());
      // Inside the transaction in which the rows of a copy are written.
      const tenantId = newId();
      expect(await cellsOf((fn) => writeTenant(side.lanes[0] as SqlRunner, tenantId, fn))).toEqual(
        expectedCells(),
      );
    } finally {
      await Promise.all([platform.close(), side.close()]);
    }
    const owner = await withOwner('b', multi.env, (sql) =>
      cellsOf((fn) => fn(platformRunner(sql))),
    );
    expect(owner).toEqual(expectedCells());
  });
});
