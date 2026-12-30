// `connectorRows` (docs/design/part-09.md 2.45, 4.6) against a local HTTPS server behind the real
// gate: the cells of JSON and CSV answers, the row limit, every code, the operations that may not
// be called for rows, and answers made to break the reader.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  connectionPin,
  readConnection,
  readConnectionByKey,
  updateConnection,
} from '../../src/connectors/index.ts';
import {
  type DataSourceContext,
  type DataSourceKind,
  dataSourceKind,
  defineDataSourceKind,
  type RowsColumn,
} from '../../src/datasources/index.ts';
import { parseCsv } from '../../src/procedures/csv-import.ts';
import { FEATURES, type Outside, startOutside, tag } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let out: Outside;
beforeAll(async () => {
  out = await startOutside();
}, 60_000);
afterAll(() => out.close());
beforeEach(() => {
  out.requests.length = 0;
});

const JSON_ROWS = { format: 'json', pointer: '/items' } as const;
const CSV_ROWS = { format: 'csv' } as const;
const col = (from: string, type: RowsColumn['type']): RowsColumn => ({ key: 'c', type, from });
const invalid = { ok: false, code: 'upstream_invalid', transient: false };
const text = (body: string | Uint8Array, status = 200) => out.answer({ status, body });

/** The cells of one value read as each type. */
async function cells(value: unknown, types: RowsColumn['type'][]) {
  text(JSON.stringify({ items: [{ v: value }] }));
  const res = await out.rows(
    JSON_ROWS,
    types.map((t) => col('/v', t)),
  );
  if (!res.ok) throw new Error(res.code);
  return res.rows[0];
}

describe('JSON rows', () => {
  it('F2-07 reads cells of every type by their pointers', async () => {
    out.json({
      data: {
        list: [
          { id: 7, name: 'Å "x"', on: true, at: '2026-03-01T23:30:00-05:00', deep: { a: [1, 2] } },
          { id: '8.5', on: 'false', at: '2026-03-02' },
        ],
      },
    });
    const res = await out.rows({ format: 'json', pointer: '/data/list' }, [
      col('/id', 'number'),
      col('/name', 'text'),
      col('/on', 'boolean'),
      col('/at', 'date'),
      col('/at', 'datetime'),
      col('/deep/a/1', 'number'),
      col('/deep', 'text'),
      col('/deep/a', 'raw'),
      col('/deep', 'raw'),
    ]);
    expect(res).toEqual({
      ok: true,
      truncated: false,
      rows: [
        // The date is the one written, not the UTC day of the moment.
        [
          7,
          'Å "x"',
          true,
          '2026-03-01',
          '2026-03-02T04:30:00.000Z',
          2,
          '{"a":[1,2]}',
          [1, 2],
          '{"a":[1,2]}',
        ],
        [8.5, null, false, '2026-03-02', '2026-03-02T00:00:00.000Z', null, null, null, null],
      ],
    });
  });

  it('F2-07 answers null for what does not convert', async () => {
    expect(await cells('abc', ['number', 'boolean', 'date', 'datetime'])).toEqual(
      Array(4).fill(null),
    );
    expect(await cells({ a: 1 }, ['number', 'boolean', 'date', 'datetime'])).toEqual(
      Array(4).fill(null),
    );
    expect(await cells(null, ['text', 'raw', 'date'])).toEqual([null, null, null]);
    expect(await cells('2026-02-30', ['date'])).toEqual([null]);
    expect(await cells('2024-02-29 10:00', ['date'])).toEqual(['2024-02-29']);
    expect(await cells('2026-13-01', ['date'])).toEqual([null]);
    expect(await cells(20260101, ['date'])).toEqual([null]);
  });

  it('F2-07 gives raw scalars and lists of scalars as they are, the rest as JSON text', async () => {
    for (const same of ['a', '', 0, -1.5, true, [], ['a', 1, null, false]]) {
      expect(await cells(same, ['raw'])).toEqual([same]);
    }
    expect(await cells([['a']], ['raw'])).toEqual(['[["a"]]']);
    text('{"items":[{"v":1e999,"w":[1,1e999]}]}');
    expect(await out.rows(JSON_ROWS, [col('/v', 'raw'), col('/w', 'raw')])).toMatchObject({
      rows: [[null, [1, null]]],
    });
  });

  it('F2-07 takes the document itself as the list, and drops a byte order mark', async () => {
    text('\uFEFF[{"a":"x"}]');
    expect(await out.rows({ format: 'json', pointer: '' }, [col('/a', 'text')])).toMatchObject({
      ok: true,
      rows: [['x']],
    });
  });
});

describe('a secret the answer echoes', () => {
  it('F2-07 is in no cell, also from escapes inside an object', async () => {
    const token = `tok/"planted"\\-${tag()}`;
    const { id } = await out.connection(token);
    const hidden = token.replace(
      /[\s\S]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    text(`{"items":[{"a":"${hidden}","o":{"${hidden}":["${hidden}"]},"l":["${hidden}"]}]}`);
    const res = await out.rows(
      JSON_ROWS,
      [col('/a', 'text'), col('/o', 'text'), col('/o', 'raw'), col('/l', 'raw')],
      { connectionId: id },
    );
    const object = '{"[secret]":["[secret]"]}';
    expect(res).toMatchObject({ rows: [['[secret]', object, object, ['[secret]']]] });
  });
});

describe('CSV rows', () => {
  it('F2-08 reads quotes, a byte order mark, line breaks in a cell and blank rows', async () => {
    text(
      '\uFEFF Name ,"Sum",Day\r\n"Berg, ""Å""",12.5,2026-01-31\r\n\r\n , ,\r\n"two\nlines",x\r\n',
    );
    const res = await out.rows(CSV_ROWS, [
      col('Day', 'date'),
      col('Name', 'text'),
      col('Sum', 'number'),
      col('Sum', 'raw'),
    ]);
    expect(res).toEqual({
      ok: true,
      truncated: false,
      rows: [
        ['2026-01-31', 'Berg, "Å"', 12.5, '12.5'],
        [null, 'two\nlines', null, 'x'],
      ],
    });
  });

  it('F2-08 a header alone is no rows; no header is no answer', async () => {
    text('Name,Sum\n');
    expect(await out.rows(CSV_ROWS, [col('Name', 'text')])).toEqual({
      ok: true,
      rows: [],
      truncated: false,
    });
    text('');
    expect(await out.rows(CSV_ROWS, [col('Name', 'text')])).toEqual(invalid);
  });
});

describe('the row limit', () => {
  it('F2-09 gives at most maxRows and says whether there were more', async () => {
    for (const [n, truncated] of [
      [2, false],
      [3, false],
      [4, true],
      [9, true],
    ] as const) {
      const list = Array.from({ length: n }, (_, i) => ({ n: i }));
      const want = { ok: true, truncated, rows: [[0], [1], [2]].slice(0, n) };
      out.json({ items: list });
      expect(await out.rows(JSON_ROWS, [col('/n', 'number')], { maxRows: 3 })).toEqual(want);
      text(`n\n${list.map((r) => `${r.n}\n\n`).join('')}`);
      expect(await out.rows(CSV_ROWS, [col('n', 'number')], { maxRows: 3 })).toEqual(want);
    }
  });
});

describe('codes', () => {
  it('F2-10 names a status that is not 200 to 299', async () => {
    for (const [status, transient] of [
      [302, false],
      [404, false],
      [500, true],
      [429, true],
    ] as const) {
      // With a body that has rows and with one that cannot be read.
      for (const body of ['{"items":[]}', '<html>']) {
        out.answer({ status, headers: { location: 'https://elsewhere.example.com/' }, body });
        expect(await out.rows(JSON_ROWS, [col('/a', 'text')])).toEqual({
          ok: false,
          code: 'upstream_status',
          status,
          transient,
        });
      }
    }
  });

  it('F2-10 names an answer that holds no rows', async () => {
    const a = [col('/a', 'text')];
    text('<html>no</html>');
    expect(await out.rows(JSON_ROWS, a)).toEqual(invalid);
    for (const doc of [{}, { items: { a: 1 } }, { items: 'x' }, { items: [{ a: 1 }, [2]] }]) {
      out.json(doc);
      expect(await out.rows(JSON_ROWS, a)).toEqual(invalid);
    }
    for (const row of [null, 'x', 1]) {
      out.json({ items: [row] });
      expect(await out.rows(JSON_ROWS, a)).toEqual(invalid);
    }
    text('Name,Sum\nx,1\n');
    expect(await out.rows(CSV_ROWS, [col('Name', 'text'), col('Total', 'number')])).toEqual(
      invalid,
    );
    // Latin-1, not UTF-8.
    text(Buffer.from('Name\nBj\u00f6rn\n', 'latin1'));
    expect(await out.rows(CSV_ROWS, [col('Name', 'text')])).toEqual(invalid);
  });

  it('F2-10 names an answer over 5 MB and a timeout', async () => {
    const pad = (bytes: number) => `{"items":[{"a":"x"}],"pad":"${'p'.repeat(bytes)}"}`;
    const rest = pad(0).length;
    text(pad(5_242_880 - rest));
    expect(await out.rows(JSON_ROWS, [col('/a', 'text')])).toMatchObject({ rows: [['x']] });
    text(pad(5_242_881 - rest));
    expect(await out.rows(JSON_ROWS, [col('/a', 'text')])).toEqual({
      ok: false,
      code: 'too_large',
      transient: false,
    });
    out.answer({ hang: true });
    expect(
      await out.rows(JSON_ROWS, [col('/a', 'text')], { input: { method: 'GET', path: '/hang' } }),
    ).toEqual({ ok: false, code: 'timeout', transient: true });
  });

  it('F2-10 passes the refusals of callConnector on', async () => {
    const a = [col('/a', 'text')];
    expect(await out.rows(JSON_ROWS, a, { connectionId: newId() })).toEqual({
      ok: false,
      code: 'connection_missing',
      transient: false,
    });
    expect(await out.rows(JSON_ROWS, a, { input: { method: 'GET', path: 'x' } })).toEqual({
      ok: false,
      code: 'invalid_input',
      transient: false,
    });
    expect(out.requests).toHaveLength(0);
  });
});

describe('only reading operations', () => {
  it('F2-11 refuses the others before any call', async () => {
    const slack = await out.slack();
    const refused = { ok: false, code: 'operation_not_allowed', transient: false };
    const a = [col('/a', 'text')];
    for (const method of ['PUT', 'PATCH', 'DELETE', 'get', 'TRACE', null]) {
      expect(await out.rows(JSON_ROWS, a, { input: { method, path: '/x' } })).toEqual(refused);
    }
    expect(await out.rows(JSON_ROWS, a, { operation: 'nope' })).toEqual(refused);
    expect(
      await out.rows(JSON_ROWS, a, {
        connectionId: slack.id,
        operation: 'post_message',
        input: { text: 'Hello' },
      }),
    ).toEqual(refused);
    expect(out.requests).toHaveLength(0);
  });

  it('F2-11 allows a POST', async () => {
    out.json({ items: [{ a: 'x' }] });
    const input = { method: 'POST', path: '/search', body: { q: 'x' } };
    expect(await out.rows(JSON_ROWS, [col('/a', 'text')], { input })).toMatchObject({ ok: true });
    expect(out.requests).toMatchObject([{ method: 'POST', body: '{"q":"x"}' }]);
  });
});

describe('answers made to break the reader', () => {
  it('F2-12 reads members named __proto__ and constructor as plain data', async () => {
    text('{"items":[{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":1}}}]}');
    const res = await out.rows(JSON_ROWS, [
      col('/__proto__/polluted', 'text'),
      col('/constructor', 'raw'),
      col('/toString', 'text'),
      col('/__proto__', 'raw'),
    ]);
    expect(res).toEqual({
      ok: true,
      truncated: false,
      rows: [['yes', '{"prototype":{"polluted":1}}', null, '{"polluted":"yes"}']],
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it('F2-12 answers a list nested a million deep and 5 MB of brackets', async () => {
    const deep = '['.repeat(1_000_000) + ']'.repeat(1_000_000);
    text(`{"items":[{"a":"x","v":${deep}}]}`);
    for (const type of ['text', 'raw'] as const) {
      expect(await out.rows(JSON_ROWS, [col('/v', type)])).toEqual(invalid);
    }
    // A column beside it is read.
    expect(await out.rows(JSON_ROWS, [col('/a', 'text')])).toMatchObject({ rows: [['x']] });
    text('['.repeat(5_242_880));
    expect(await out.rows({ format: 'json', pointer: '' }, [col('/a', 'text')])).toEqual(invalid);
    text('['.repeat(2_621_440) + ']'.repeat(2_621_440));
    expect(await out.rows({ format: 'json', pointer: '' }, [col('/a', 'text')])).toEqual(invalid);
  }, 60_000);

  it('F2-12 refuses cells that together are many times the answer', async () => {
    const fifty = (from: string, type: RowsColumn['type']) => Array(50).fill(col(from, type));
    const long = 'x'.repeat(5_000_000);
    // Without a limit the 50 lists take over 3 GB.
    text(`{"items":[{"v":[${'1,'.repeat(2_500_000)}1]}]}`);
    expect(await out.rows(JSON_ROWS, fifty('/v', 'raw'))).toEqual(invalid);
    expect(await out.rows(JSON_ROWS, fifty('/v', 'text'))).toEqual(invalid);
    text(`{"items":[{"v":"${long}"}]}`);
    expect(await out.rows(JSON_ROWS, fifty('/v', 'text'))).toEqual(invalid);
    // One value of the full size, also named by a few columns, is read.
    expect(await out.rows(JSON_ROWS, [col('/v', 'text'), col('/v', 'raw')])).toEqual({
      ok: true,
      rows: [[long, long]],
      truncated: false,
    });
    text(`v\n${long}\n`);
    expect(await out.rows(CSV_ROWS, fifty('v', 'text'))).toEqual(invalid);
  }, 60_000);

  it('F2-12 leaves millions of blank CSV rows out as it reads', async () => {
    // Kept as rows, these take over 1 GB.
    text(`a\n${'\n'.repeat(5_242_870)}x\n`);
    expect(await out.rows(CSV_ROWS, [col('a', 'text')])).toEqual({
      ok: true,
      rows: [['x']],
      truncated: false,
    });
    expect(parseCsv('\na\n\n , \nx\ny\n', 2)).toEqual([['a'], ['x']]);
    expect(parseCsv('a\n\nx\n')).toEqual([['a'], [''], ['x']]);
  }, 60_000);
});

describe('the kind connector', () => {
  const context = (connectionKey: string, extra: Partial<DataSourceContext> = {}) =>
    ({
      db: out.db,
      actor: out.actor,
      features: FEATURES,
      params: {},
      body: {
        name: { en: 'Orders' },
        kind: 'connector',
        connectionKey,
        operation: 'request',
        input: { method: 'GET', path: '/orders/{{param:id}}' },
        params: [{ name: 'id', type: 'text' }],
        rows: { format: 'json', pointer: '/items' },
        columns: [{ key: 'a', name: { en: 'A' }, type: 'text', from: '/a' }],
      },
      ...extra,
    }) satisfies DataSourceContext;
  const kind = () => dataSourceKind('connector') as DataSourceKind;

  it('F2-07 reads rows of the connection its body names', async () => {
    const { key } = await out.connection();
    out.json({ items: [{ a: 'x' }, { a: 'y' }] });
    expect(await kind().rows(context(key, { params: { id: 'o-1' } }), 1)).toEqual({
      rows: [['x']],
      truncated: true,
    });
    expect(out.requests).toMatchObject([{ method: 'GET', path: '/v1/orders/o-1' }]);
    out.answer({ status: 404 });
    expect(await kind().rows(context(key, { params: { id: 'o-1' } }), 1)).toEqual({
      error: 'upstream_status',
      status: 404,
    });
  });

  it('F2-10 its state follows the connection; its refusals make no call', async () => {
    const { id, key } = await out.connection();
    const row = await readConnectionByKey(out.db, key);
    if (row === null) throw new Error('no connection');
    expect(await kind().state(context(key))).toEqual({ state: `${id}:${connectionPin(row)}` });

    expect(await kind().rows(context(key, { params: { id: '../x' } }), 1)).toEqual({
      error: 'invalid_param',
    });
    const params = { id: 'o-1' };
    for (const [ctx, error] of [
      [context(`gone_${tag()}`, { params }), 'connection_missing'],
      [context(key, { params, features: ['datasources.core'] }), 'connector_off'],
    ] as const) {
      expect(await kind().state(ctx)).toEqual({ error });
      expect(await kind().rows(ctx, 1)).toEqual({ error });
    }
    await updateConnection(out.db, out.actor, { id, expectedVersion: 1, status: 'disabled' });
    expect((await readConnection(out.db, id))?.status).toBe('disabled');
    expect(await kind().state(context(key))).toEqual({ error: 'connection_disabled' });
    expect(await kind().rows(context(key, { params }), 1)).toEqual({
      error: 'connection_disabled',
    });
    expect(out.requests).toHaveLength(0);
  });

  it('F2-11 a second, different kind of one name is refused', () => {
    const own = kind();
    expect(own.feature).toBe('datasources.core');
    expect(() => defineDataSourceKind(own)).not.toThrow();
    expect(() => defineDataSourceKind({ ...own })).toThrow(TypeError);
    expect(dataSourceKind('connector')).toBe(own);
    expect(dataSourceKind('constructor')).toBeUndefined();
  });
});
