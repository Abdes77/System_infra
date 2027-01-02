// `recordsPointingAt` (step T12IS03b): the records, live and deleted, whose relation field holds one
// of some ids, page by page. The result is compared with a plain search over every row, made here in
// JavaScript from what is stored. With `ERP_SLOW_TESTS=1` the last test has 1,000,000 records of the
// type; each page runs as the app's own role, `erp_client`.
import type { TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  POINTING_LIMIT_MAX,
  type PointingInput,
  recordsPointingAt,
} from '../../src/store/erase.ts';
import { idOf, STORES, type World, worlds } from './support.ts';

const { world, purge } = worlds();
afterAll(purge, 300_000);

const SIZE = process.env.ERP_SLOW_TESTS === '1' ? 1_000_000 : 20_000;

describe.each(STORES)('%s storage', (store) => {
  let w: World;
  let anna: string;
  let bert: string;
  beforeAll(async () => {
    w = await world(store);
    [anna, bert] = [await w.addTown('Annaqx'), await w.addTown('Bertqx')];
  });
  const json = store === 'table' ? 'extra' : 'data';

  const page = (input: Omit<PointingInput, 'typeId'>, of = w) =>
    of.db.read((tx) => recordsPointingAt(tx, w.schema, { typeId: w.type.id, ...input }));
  /** Every page to its end, with what each held. */
  const walk = async (key: string, ids: string[], limit: number, of = w) => {
    const pages: string[][] = [];
    let after: string | null = null;
    for (;;) {
      const got = await page({ viaFieldId: idOf(w.type, key), ids, limit, after }, of);
      pages.push(got.ids);
      if (got.next === null) return pages;
      // It only rises, so it ends.
      expect(got.next > (after ?? '')).toBe(true);
      after = got.next;
    }
  };
  const rowsInTable = async () =>
    (
      await w.owner((c) =>
        c.query(`select 1 from ${w.table} where tenant_id = $1::uuid`, [w.tenant.tenantId]),
      )
    ).length;
  /** The same set by looking at each row of the table, in the order of the ids. */
  const plain = async (key: string, ids: string[]): Promise<string[]> => {
    const field = w.type.fields.find((f) => f.key === key);
    const rows = await w.owner((c) =>
      c.query<{ row: Record<string, unknown> & { id: string; type_id: string } }>(
        `select to_jsonb(r) as row from ${w.table} r where tenant_id = $1::uuid`,
        [w.tenant.tenantId],
      ),
    );
    const held = (value: unknown) => [value].flat().some((v) => ids.includes(v as string));
    return rows
      .filter(({ row }) => row.type_id === w.type.id)
      .filter(({ row }) => {
        const inJson = (row[json] as Record<string, unknown>)[field?.id as string];
        return held(inJson) || (field?.column !== undefined && held(row[field.column]));
      })
      .map(({ row }) => row.id)
      .sort();
  };

  it('finds what a plain search finds, live and deleted, whatever the size of the pages', async () => {
    const point = (n: number): Record<string, unknown> =>
      [
        { reference: anna },
        { reference: bert, links: [anna, bert] },
        { links: [bert] },
        {},
        { reference: bert },
      ][n % 5] as Record<string, unknown>;
    const deleted = new Set<string>();
    for (let n = 0; n < 30; n += 1) {
      const id = await w.create({ text: `P${n}`, email: `p${n}@erase.example.test`, ...point(n) });
      if (n % 3 === 0) {
        await w.remove(id);
        deleted.add(id);
      }
      // Rows of another type between them, in the same table for a `json` type.
      if (n % 4 === 0) await w.addTown(`Between ${n}`);
    }
    for (const [key, ids, count] of [
      ['reference', [anna], 6],
      ['reference', [anna, bert], 18],
      ['links', [anna], 6],
      ['links', [bert, newId()], 12],
      ['links', [newId()], 0],
    ] as const) {
      const expected = await plain(key, [...ids]);
      expect(expected).toHaveLength(count);
      if (count > 0) {
        expect(expected.some((id) => deleted.has(id))).toBe(true);
        expect(expected.some((id) => !deleted.has(id))).toBe(true);
      }
      for (const limit of [1, 2, 7, 1000]) {
        const pages = await walk(key, [...ids], limit);
        // In order, each once.
        expect(pages.flat(), `${key}, ${limit}`).toEqual(expected);
        if (limit === 1) expect(pages.some((p) => p.length === 0)).toBe(true);
        if (limit === 1000) expect(pages).toHaveLength(1);
        // Each row of the table is read once: the pages go on from the last row, not the last find.
        expect(pages).toHaveLength(Math.floor((await rowsInTable()) / limit) + 1);
      }
    }
  });

  it('ends after a last page that was exactly full, and when there is nothing', async () => {
    const rows = await rowsInTable();
    const input = { viaFieldId: idOf(w.type, 'reference'), ids: [anna], limit: rows };
    const full = await page(input);
    expect(full.next).not.toBeNull();
    expect(await page({ ...input, after: full.next })).toEqual({ ids: [], next: null });
    expect((await page({ ...input, limit: rows + 1 })).next).toBeNull();
    expect(await page({ ...input, ids: [] })).toEqual({ ids: [], next: null });
  });

  it('finds a value left where the field had none of its own, and one a deletion left alone', async () => {
    const [id, binned] = [
      await w.create({ text: 'Left', email: 'left@erase.example.test' }),
      await w.create({ text: 'Binned', email: 'binned@erase.example.test', links: [anna] }),
    ];
    const person = newId();
    const set = (field: string, value: unknown, of: string) =>
      w.owner((c) =>
        c.query(`update ${w.table} set ${json} = ${json} || $2::jsonb where id = $1::uuid`, [
          of,
          JSON.stringify({ [field]: value }),
        ]),
      );
    await set(idOf(w.type, 'reference'), person, id);
    await set(idOf(w.type, 'links'), [anna, person], binned);
    await w.remove(binned);
    expect((await walk('reference', [person], 1000)).flat()).toEqual([id]);
    expect((await walk('links', [person], 1000)).flat()).toEqual([binned]);
  });

  if (store === 'table')
    it('finds a list that has a column of its own, and what was left of it', async () => {
      // The column the sample gives a list of choices, given to a list of records.
      const schema = {
        types: w.schema.types.map((t) => ({
          ...t,
          fields: t.fields.map((f) =>
            t.id === w.type.id && f.key === 'multi_choice'
              ? {
                  id: f.id,
                  key: f.key,
                  type: 'multiReference' as const,
                  column: f.column as string,
                }
              : f,
          ),
        })),
      };
      const fieldId = idOf(w.type, 'multi_choice');
      const [one, other] = [newId(), newId()];
      const s = w.storeOf(schema);
      const made: string[] = [];
      for (const [n, list] of [[one], [other, one], [other], [other, one]].entries()) {
        const row = await s.create(w.type.id, {
          values: {
            [idOf(w.type, 'text')]: `List ${n}`,
            [idOf(w.type, 'email')]: `list${n}@erase.example.test`,
            [fieldId]: list,
          },
        });
        made.push(row.id);
      }
      await s.remove(w.type.id, made[3] as string, { expectedVersion: 1 });
      // And one whose value is from before the column: it lies in `extra`, beside another one.
      await w.owner((c) =>
        c.query(`update ${w.table} set extra = extra || $2::jsonb where id = $1::uuid`, [
          made[2],
          JSON.stringify({ [fieldId]: [one] }),
        ]),
      );
      const columns = await w.owner((c) =>
        c.query<{ id: string }>(
          `select id::text as id from ${w.table} where id = any($1::uuid[]) and c_jsonb ? $2`,
          [made, one],
        ),
      );
      expect(columns).toHaveLength(3);
      const got = await w.db.read((tx) =>
        recordsPointingAt(tx, schema, {
          ...{ typeId: w.type.id, viaFieldId: fieldId, ids: [one] },
          limit: 1000,
        }),
      );
      expect(got).toEqual({ ids: [...made].sort(), next: null });
    });

  it('finds nothing of another tenant, also with its ids', async () => {
    const elsewhere = await world(store);
    const { type } = w;
    const id = newId();
    // The same schema there, and a record that points at the same id.
    await elsewhere.storeOf(w.schema).create(type.id, {
      id,
      values: {
        [idOf(type, 'text')]: 'Theirs',
        [idOf(type, 'email')]: 'theirs@erase.example.test',
        [idOf(type, 'reference')]: anna,
      },
    });
    expect((await walk('reference', [anna], 1000, elsewhere)).flat()).toEqual([id]);
    expect((await walk('reference', [anna], 1000)).flat()).not.toContain(id);
    // Row security would hide such a row as well: the statement asks for the tenant by itself.
    const sent: { text: string; params: unknown[] }[] = [];
    await w.db.read((tx) => {
      const query = (text: string, params: unknown[] = []) => {
        sent.push({ text, params });
        return tx.query(text, params);
      };
      const noting = { ...tx, tenantId: tx.tenantId, query } as unknown as TenantReadTx;
      const input = { typeId: type.id, viaFieldId: idOf(type, 'reference'), ids: [anna] };
      return recordsPointingAt(noting, w.schema, { ...input, limit: 10, after: null });
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toMatch(/where r\.tenant_id = \$1::uuid/);
    expect(sent[0]?.params[0]).toBe(w.tenant.tenantId);
  });

  it('leaves out a row of another type that holds the same value under the same field', async () => {
    const target = newId();
    const made = async (email: string) => {
      const id = await w.create({ text: email, email });
      await w.owner((c) =>
        c.query(`update ${w.table} set ${json} = ${json} || $2::jsonb where id = $1::uuid`, [
          id,
          JSON.stringify({ [idOf(w.type, 'reference')]: target }),
        ]),
      );
      return id;
    };
    const [ours, foreign] = [
      await made('ours@erase.example.test'),
      await made('foreign@erase.example.test'),
    ];
    await w.owner((c) =>
      c.query(`update ${w.table} set type_id = $2::uuid where id = $1::uuid`, [foreign, newId()]),
    );
    expect((await walk('reference', [target], 1000)).flat()).toEqual([ours]);
  });

  it('refuses what it cannot search, before it reads', async () => {
    const good = { viaFieldId: idOf(w.type, 'reference'), ids: [anna], limit: 10 };
    for (const bad of [
      { viaFieldId: idOf(w.type, 'text') },
      { viaFieldId: idOf(w.type, 'user') },
      { viaFieldId: newId() },
      { ids: ['x'] },
      { ids: [anna.toUpperCase()] },
      { ids: anna as never },
      { after: 'x' },
      { limit: 0 },
      { limit: 1.5 },
      { limit: POINTING_LIMIT_MAX + 1 },
      { limit: undefined as never },
    ]) {
      await expect(page({ ...good, ...bad }), JSON.stringify(bad)).rejects.toBeInstanceOf(
        TypeError,
      );
    }
    await expect(
      w.db.read((tx) => recordsPointingAt(tx, w.schema, { typeId: newId(), ...good })),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it(`reads ${SIZE} records of the type in pages under 2 seconds each`, async () => {
    const big = await world(store);
    const target = newId();
    const [reference, links] = ['reference', 'links'].map((k) => {
      const field = w.type.fields.find((f) => f.key === k);
      return { id: field?.id as string, column: field?.column };
    }) as [{ id: string; column?: string }, { id: string; column?: string }];
    // Ids in no order, which is the worst one for a walk by the key; each row with some weight; every
    // third row deleted; one in 1,000 points at the target, by one field or the other.
    const list = `case when n % 2000 = 7 then jsonb_build_array($3::text) else '[]'::jsonb end`;
    const own = reference.column
      ? { columns: `, ${reference.column}, extra`, json: '' }
      : {
          columns: ', data',
          json: `'${reference.id}', case when n % 2000 = 1007 then $3::text end,`,
        };
    const point = reference.column ? `, case when n % 2000 = 1007 then $3::uuid end` : '';
    await big.owner(async (c) => {
      await c.query(`set local statement_timeout = 0`);
      await c.query(
        `insert into ${big.table} (tenant_id, id, type_id, deleted_at${own.columns})
         select $1::uuid, gen_random_uuid(), $2::uuid, case when n % 3 = 0 then now() end${point},
                jsonb_strip_nulls(jsonb_build_object(${own.json} '${links.id}', ${list},
                                                     '${newId()}', repeat('weight ', 30)))
           from generate_series(1, ${SIZE}) n`,
        [big.tenant.tenantId, w.type.id, target],
      );
    });
    const expected = async (where: string) =>
      (
        await big.owner((c) =>
          c.query<{ id: string }>(
            `select id::text as id from ${big.table}
              where tenant_id = $1::uuid and ${where} order by id`,
            [big.tenant.tenantId, target],
          ),
        )
      ).map((r) => r.id);
    const inJson = (id: string) => `${json} -> '${id}' @> to_jsonb($2::text)`;
    for (const [key, where] of [
      ['reference', reference.column ? `${reference.column} = $2::uuid` : inJson(reference.id)],
      ['links', inJson(links.id)],
    ] as const) {
      // The first without statistics, as right after an import, the second with them.
      if (key === 'links') await big.owner((c) => c.query(`analyze ${big.table}`));
      const all = await expected(where);
      expect(all).toHaveLength(SIZE / 2000);
      const found: string[] = [];
      const times: number[] = [];
      let after: string | null = null;
      do {
        const began = performance.now();
        const got = await page(
          { viaFieldId: idOf(w.type, key), ids: [target], limit: 5_000, after },
          big,
        );
        times.push(performance.now() - began);
        found.push(...got.ids);
        after = got.next;
      } while (after !== null);
      expect(found).toEqual(all);
      times.sort((a, b) => a - b);
      const [median, worst] = [times[Math.floor(times.length / 2)], times.at(-1)] as number[];
      // In the middle of the table, as the app's own role: along the primary key, no further than
      // the page.
      const middle = all[Math.floor(all.length / 2)] as string;
      const input = { typeId: w.type.id, viaFieldId: idOf(w.type, key), ids: [target] };
      const plan = await big.db.read(async (tx) => {
        let lines: string[] = [];
        const explained = {
          ...tx,
          query: async (text: string, params?: unknown[]) => {
            const rows = await tx.query<{ 'QUERY PLAN': string }>(
              `explain (analyze, buffers, costs off) ${text}`,
              params,
            );
            lines = rows.map((r) => r['QUERY PLAN']);
            return [];
          },
        } as unknown as TenantReadTx;
        await recordsPointingAt(explained, w.schema, { ...input, limit: 5_000, after: middle });
        return lines.join('\n');
      });
      if (SIZE === 1_000_000) {
        // A small table is read whole and sorted, which is faster there.
        expect(plan).toMatch(/Index Scan using \S*pkey/);
        expect(plan).not.toMatch(/Seq Scan|Bitmap/);
        console.log(
          `${store} ${key}: ${times.length} pages, median ${median?.toFixed(0)} ms, slowest ${worst?.toFixed(0)} ms\n${plan}`,
        );
      }
      expect(worst).toBeLessThan(2_000);
    }
  }, 600_000);
});
