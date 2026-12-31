import type { JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { readQuery } from './fakes/google.ts';
import {
  EXCEL_ID,
  googleSheetsFake as fake,
  MASKS,
  PRIVATE_ID,
  QUOTED_TITLE,
  SMALL_ID,
  SPREADSHEET_A,
  SPREADSHEET_B,
} from './fakes/google-sheets.ts';
import type { FakeWorld } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const TOKENS: ReadonlySet<string> = new Set(['t1']);

function request(path: string, search: string, token = 't1'): RecordedRequest {
  const url = `${path}?${search}`;
  return {
    method: 'GET',
    path,
    query: Object.fromEntries(new URL(url, 'https://test.invalid').searchParams),
    url,
    headers: { authorization: `Bearer ${token}` },
    body: '',
  };
}

function asking(
  id: string,
  mask: keyof typeof MASKS,
  ranges: string[] = [],
  extra: [string, string][] = [],
): RecordedRequest {
  const query = new URLSearchParams([
    ['fields', MASKS[mask]],
    ['prettyPrint', 'false'],
    ...ranges.map((range): [string, string] => ['ranges', range]),
    ...extra,
  ]);
  return request(`/v4/spreadsheets/${id}`, query.toString());
}

const range = (tab: string, from: number, last: string, to: number) =>
  `'${tab.replaceAll("'", "''")}'!A${from}:${last}${to}`;

interface Cell {
  effectiveValue?: {
    stringValue?: string;
    numberValue?: number;
    boolValue?: boolean;
    errorValue?: { type: string };
  };
  formattedValue?: string;
  effectiveFormat?: { numberFormat: { type: string; pattern: string } };
}
interface Block {
  startRow?: number;
  startColumn?: number;
  rowData?: { values?: Cell[] }[];
}
interface Body {
  spreadsheetId?: string;
  sheets: {
    properties?: {
      sheetId?: number;
      title?: string;
      index?: number;
      sheetType?: string;
      hidden?: boolean;
      gridProperties?: { rowCount: number; columnCount: number };
    };
    data: Block[];
  }[];
  error?: { code: number; status: string };
}

async function send(
  world: FakeWorld,
  req: RecordedRequest,
): Promise<{ status: number; body: Body }> {
  const reply: TestReply = await world.answer(req, TOKENS);
  if ('hang' in reply) throw new Error('the fake hangs');
  return { status: reply.status, body: JSON.parse(reply.body as string) as Body };
}

const ok = async (world: FakeWorld, req: RecordedRequest): Promise<Body> => {
  const { status, body } = await send(world, req);
  expect(status).toBe(200);
  return body;
};

const refusal = async (req: RecordedRequest) => {
  const { status, body } = await send(fake.world(), req);
  return [status, body.error?.status];
};

const page = (world: FakeWorld, id: string, ranges: string[]) =>
  ok(world, asking(id, 'cells', ranges));

/** The cells of one row of `Kunder`, columns A to Z. */
async function rowOf(n: number): Promise<Cell[]> {
  const body = await page(fake.world(), SPREADSHEET_A, [range('Kunder', n, 'Z', n)]);
  return body.sheets[0]?.data[0]?.rowData?.[0]?.values ?? [];
}

const values = (cells: Cell[]) => cells.map((cell) => cell.effectiveValue);
const INVALID = [400, 'INVALID_ARGUMENT'];
const KUNDER = `${SPREADSHEET_A}:0`;

describe('answers', () => {
  it('takes only a known token', async () => {
    const req = asking(SPREADSHEET_A, 'spreadsheet');
    req.headers.authorization = 'Bearer old';
    expect(await refusal(req)).toEqual([401, 'UNAUTHENTICATED']);
    delete req.headers.authorization;
    expect(await refusal(req)).toEqual([401, 'UNAUTHENTICATED']);
  });

  it('is strict about the query and keeps repeated names', async () => {
    const read = readQuery('/x?ranges=a&ranges=b', { ranges: 'repeated' });
    expect(read.values?.get('ranges')).toEqual(['a', 'b']);
    const path = `/v4/spreadsheets/${SPREADSHEET_A}`;
    const fields = `fields=${MASKS.access}`;
    for (const search of [
      `${fields}`,
      'prettyPrint=false',
      `${fields}&prettyPrint=true`,
      `${fields}&prettyPrint=false&includeGridData=true`,
      `${fields}&prettyPrint=false&${fields}`,
      `${fields}&prettyPrint=false&ranges=`,
      `${fields}&prettyPrint=false&ranges=A1`,
      'fields=sheets&prettyPrint=false',
    ]) {
      expect(await refusal(request(path, search))).toEqual(INVALID);
    }
    expect(await refusal(asking(SPREADSHEET_A, 'cells'))).toEqual(INVALID);
    expect(await refusal(asking(SPREADSHEET_A, 'heads', ['Kunder!A1:B2']))).toEqual(INVALID);
  });

  it('refuses an unknown tab and a range that leaves the grid', async () => {
    for (const bad of [
      range('Ingen', 1, 'B', 2),
      range('Diagram', 1, 'B', 2),
      range(QUOTED_TITLE, 27, 'B', 27),
      range(QUOTED_TITLE, 1, 'B', 27),
      range(QUOTED_TITLE, 1, 'F', 2),
      `'Dold'!B1:B2`,
      range('Dold', 3, 'A', 2),
    ]) {
      expect(await refusal(asking(SPREADSHEET_A, 'cells', [bad]))).toEqual(INVALID);
    }
  });

  it('answers each id as Google does', async () => {
    for (const mask of ['spreadsheet', 'access'] as const) {
      expect(await refusal(asking(EXCEL_ID, mask))).toEqual([400, 'FAILED_PRECONDITION']);
      expect(await refusal(asking(PRIVATE_ID, mask))).toEqual([403, 'PERMISSION_DENIED']);
      const unknown = 'erp-connection-test-no-such-sheet-0000000000';
      expect(await refusal(asking(unknown, mask))).toEqual([404, 'NOT_FOUND']);
    }
    expect(await ok(fake.world(), asking(SPREADSHEET_B, 'access'))).toEqual({
      spreadsheetId: SPREADSHEET_B,
    });
  });

  it('lists the tabs in order, leaving out what Google leaves out', async () => {
    const body = await ok(fake.world(), asking(SPREADSHEET_A, 'spreadsheet'));
    expect(body.sheets.map((s) => s.properties)).toEqual([
      { title: 'Kunder', sheetType: 'GRID', gridProperties: { rowCount: 3400, columnCount: 26 } },
      {
        sheetId: 4711,
        title: QUOTED_TITLE,
        index: 1,
        sheetType: 'GRID',
        gridProperties: { rowCount: 26, columnCount: 5 },
      },
      {
        sheetId: 12,
        title: 'Tom',
        index: 2,
        sheetType: 'GRID',
        gridProperties: { rowCount: 1000, columnCount: 26 },
      },
      { sheetId: 13, title: 'Diagram', index: 3, sheetType: 'OBJECT' },
      {
        sheetId: 14,
        title: 'Dold',
        index: 4,
        sheetType: 'GRID',
        hidden: true,
        gridProperties: { rowCount: 25, columnCount: 1 },
      },
    ]);
  });

  it('gives the tabs asked for in tab order and the blocks in the order asked', async () => {
    const body = await ok(
      fake.world(),
      asking(SPREADSHEET_A, 'heads', [
        range('Dold', 1, 'A', 2),
        range('Tom', 1, 'Z', 20),
        range('Kunder', 2, 'B', 2),
        range('Kunder', 1, 'B', 1),
      ]),
    );
    expect(body.sheets.map((s) => s.properties)).toEqual([
      undefined,
      { sheetId: 12 },
      { sheetId: 14 },
    ]);
    expect(body.sheets[0]?.data).toEqual([
      { rowData: [{ values: [{ formattedValue: 'Namn' }, { formattedValue: 'E-post' }] }] },
      {
        rowData: [{ values: [{ formattedValue: 'Kundregister för det påhittade företaget' }] }],
      },
    ]);
    // No filled cell: no `rowData`.
    expect(body.sheets[1]?.data).toEqual([{}]);
  });

  it('writes startRow only past the first row, {} for a row between, and no trailing empties', async () => {
    const world = fake.world();
    const body = await page(world, SPREADSHEET_A, [
      range('Kunder', 1, 'Z', 1),
      range('Kunder', 6, 'Z', 8),
      range('Kunder', 789, 'Z', 790),
    ]);
    const [first, between, blank] = body.sheets[0]?.data ?? [];
    expect(first?.startRow).toBeUndefined();
    expect(first?.startColumn).toBeUndefined();
    expect(first?.rowData?.[0]?.values).toHaveLength(1);
    expect(between?.startRow).toBe(5);
    expect(between?.rowData?.[1]).toEqual({});
    expect(between?.rowData).toHaveLength(3);
    expect(blank).toEqual({ startRow: 788 });
    expect(body.sheets[0]?.properties).toEqual({
      gridProperties: { rowCount: 3400, columnCount: 26 },
    });
    const later = await page(world, SPREADSHEET_A, [`'Kunder'!B2:B2`]);
    expect(later.sheets[0]?.data[0]).toMatchObject({ startRow: 1, startColumn: 1 });
  });

  it('writes 0 and false, and no format for a plain cell', async () => {
    const cells = await rowOf(5);
    expect(cells[9]?.effectiveValue).toEqual({ numberValue: 0 });
    expect(cells[10]?.effectiveValue).toEqual({ boolValue: false });
    expect(cells[0]).toEqual({
      effectiveValue: { stringValue: 'Kund 5' },
      formattedValue: 'Kund 5',
    });
  });
});

describe('rows', () => {
  it('has four objects, each with more than 20 rows and every column written', () => {
    expect(fake.objects.map((o) => o.key)).toEqual([
      KUNDER,
      `${SPREADSHEET_A}:4711`,
      `${SPREADSHEET_A}:14`,
      `${SPREADSHEET_B}:99`,
    ]);
    for (const object of fake.objects) {
      expect(object.rows.length).toBeGreaterThan(20);
      for (const column of object.columns) {
        expect(object.rows.some((row) => column in (row.cells ?? {}))).toBe(true);
      }
      for (const row of object.rows) {
        for (const column of Object.keys(row.cells ?? {})) expect(object.columns).toContain(column);
      }
    }
    expect(fake.objects[0]?.rows.length).toBeGreaterThanOrEqual(3200);
  });

  it('names exactly the rows that are filled below the header', async () => {
    const tabs = [
      [SPREADSHEET_A, 'Kunder', 'Z', 3400, 2],
      [SPREADSHEET_A, QUOTED_TITLE, 'E', 26, 1],
      [SPREADSHEET_A, 'Dold', 'A', 25, 1],
      [SPREADSHEET_B, 'Orders', 'Z', 100, 1],
    ] as const;
    for (const [i, [id, title, last, rows, header]] of tabs.entries()) {
      const body = await page(fake.world(), id, [range(title, 1, last, rows)]);
      const filled = (body.sheets[0]?.data[0]?.rowData ?? []).flatMap((row, at) =>
        row.values !== undefined && at + 1 > header ? [String(at + 1)] : [],
      );
      expect(filled).toEqual(fake.objects[i]?.rows.map((row) => row.id));
    }
  });

  it('has the title, the headers and the column without one', async () => {
    const head = await rowOf(2);
    expect(head.map((cell) => cell.formattedValue)).toEqual([
      'Namn',
      'E-post',
      'Telefon',
      undefined,
      'Postnr',
      'Namn',
      'Kund sedan',
      'Senast kontakt',
      'Belopp',
      'Rabatt',
      'Aktiv',
      'Ring kl',
      'Status',
      'Anteckning',
      'Mobil',
    ]);
    expect(await rowOf(1)).toHaveLength(1);
    const body = await page(fake.world(), SPREADSHEET_A, [range('Kunder', 3, 'P', 100)]);
    const sixteenth = (body.sheets[0]?.data[0]?.rowData ?? []).findIndex((r) => r.values?.[15]);
    expect(sixteenth + 3).toBe(100);
  });

  it('has a ragged row, blank rows and two rows alike', async () => {
    expect(await rowOf(4)).toHaveLength(2);
    for (const n of [7, 789, 790, 1500, 1501, 1502]) expect(await rowOf(n)).toEqual([]);
    expect(await rowOf(2001)).toEqual(await rowOf(2002));
    const beyond = await rowOf(900);
    expect(beyond[17]?.formattedValue).toBe('Utanför');
    expect(beyond[16]).toEqual({});
  });

  it('has the numbers and their shown forms', async () => {
    const cell = async (n: number, at: number) => {
      const found = (await rowOf(n))[at];
      return [found?.effectiveValue?.numberValue, found?.formattedValue];
    };
    expect(await cell(9, 2)).toEqual([701234567, '0701234567']);
    expect(await cell(10, 2)).toEqual([701234567, '701234567']);
    expect(await cell(11, 4)).toEqual([45134, '451 34']);
    expect(await cell(12, 6)).toEqual([46083, '2026-03-02']);
    expect(await cell(12, 7)).toEqual([46083.5625, '2026-03-02 13:30']);
    expect(await cell(13, 7)).toEqual([46204.5, '2026-07-01 12:00']);
    expect(await cell(14, 8)).toEqual([1250.5, '1 250,50 kr']);
    expect(await cell(14, 9)).toEqual([0.25, '25 %']);
    expect(await cell(14, 11)).toEqual([0.375, '09:00']);
    expect(await cell(18, 6)).toEqual([-30, '1899-11-30']);
    expect(await cell(20, 14)).toEqual([701740605, '070-174 06 05']);
    expect(await cell(21, 4)).toEqual([1234, '012 34']);
    expect(await cell(22, 14)).toEqual([46701740606, '+46 70 174 06 06']);
    expect(await cell(25, 6)).toEqual([46083.25, '2026-03-02']);
    expect((await rowOf(25))[6]?.effectiveFormat?.numberFormat.type).toBe('DATE');
  });

  it('has one currency pattern, and one amount without a currency', async () => {
    const body = await page(fake.world(), SPREADSHEET_A, [range('Kunder', 3, 'Z', 3250)]);
    const odd = (body.sheets[0]?.data[0]?.rowData ?? []).flatMap((row, i) => {
      const format = row.values?.[8]?.effectiveFormat?.numberFormat;
      return format === undefined || format.pattern === '#,##0.00 [$kr-41D]'
        ? []
        : [[i + 3, format]];
    });
    expect(odd).toEqual([[23, { type: 'CURRENCY', pattern: '#,##0.00 "kr"' }]]);
  });

  it('has errors, a long note, hostile text, booleans and a typed date', async () => {
    expect((await rowOf(15))[12]?.effectiveValue?.errorValue?.type).toBe('N_A');
    expect((await rowOf(24))[12]?.effectiveValue?.errorValue?.type).toBe('LOADING');
    expect((await rowOf(16))[13]?.formattedValue).toHaveLength(40_000);
    const note = (await rowOf(17))[13]?.effectiveValue?.stringValue ?? '';
    for (const part of ['\n', '"', "'", '=1+1', '🎉', '|']) expect(note).toContain(part);
    expect((await rowOf(19))[6]?.effectiveValue).toEqual({ stringValue: '2 mars 2026' });
    expect(values(await rowOf(14))[10]).toEqual({ boolValue: true });
    expect(values(await rowOf(5))[10]).toEqual({ boolValue: false });
  });

  it('has the languages and zones, and times in the second spreadsheet', async () => {
    const world = fake.world();
    const about = async (id: string) =>
      ((await ok(world, asking(id, 'spreadsheet'))) as unknown as JsonObject).properties;
    expect(await about(SPREADSHEET_A)).toEqual({
      title: 'Kundregister (påhittat)',
      locale: 'sv_SE',
      timeZone: 'Europe/Stockholm',
    });
    expect(await about(SPREADSHEET_B)).toMatchObject({ timeZone: 'GMT-07:00' });
    const orders = await page(world, SPREADSHEET_B, [range('Orders', 2, 'C', 31)]);
    const created = (orders.sheets[0]?.data[0]?.rowData ?? []).map((row) => row.values?.[2]);
    expect(created).toHaveLength(30);
    for (const cell of created) {
      expect(cell?.effectiveFormat?.numberFormat.type).toBe('DATE_TIME');
    }
    expect(created.slice(0, 2).map((cell) => cell?.effectiveValue?.numberValue)).toEqual([
      46083.5625, 46204.5,
    ]);
  });

  it('writes a format for every number that is shown in another form', async () => {
    const body = await page(fake.world(), SPREADSHEET_A, [range('Kunder', 3, 'Z', 3250)]);
    const bare = (body.sheets[0]?.data[0]?.rowData ?? [])
      .flatMap((row) => row.values ?? [])
      .filter((cell) => {
        const n = cell.effectiveValue?.numberValue;
        return n !== undefined && !cell.effectiveFormat && cell.formattedValue !== String(n);
      });
    expect(bare).toEqual([]);
  });

  it('has the small tabs', async () => {
    const world = fake.world();
    const list = await ok(world, asking(SMALL_ID, 'spreadsheet'));
    expect(list.sheets.map((s) => [s.properties?.sheetId, s.properties?.title])).toEqual([
      [7, 'Liten'],
      [8, 'Bara rubrik'],
    ]);
    const small = await page(world, SMALL_ID, [range('Liten', 1, 'Z', 4)]);
    expect(small.sheets[0]?.data[0]?.rowData).toHaveLength(4);
    const only = await page(world, SMALL_ID, [range('Bara rubrik', 1, 'Z', 10)]);
    expect(only.sheets[0]?.data[0]?.rowData).toHaveLength(1);
    expect(fake.params.spreadsheets?.join()).not.toContain(SMALL_ID);
  });

  it('sends samples that the fake answers, with all three query names', async () => {
    const [spreadsheet] = fake.inputs.import_spreadsheet ?? [];
    expect(spreadsheet).toEqual({ spreadsheet: SPREADSHEET_A });
    expect(Object.keys(fake.inputs)).toEqual(['import_spreadsheet', 'import_heads', 'import_page']);
    for (const input of fake.inputs.import_page ?? []) {
      const rows = input.rows as { from: number; to: number }[];
      await page(
        fake.world(),
        SPREADSHEET_A,
        rows.map((r) => range('Kunder', r.from, 'Z', r.to)),
      );
    }
  });
});

describe('world', () => {
  const count = async (world: FakeWorld, at: number) =>
    (await ok(world, asking(SPREADSHEET_A, 'spreadsheet'))).sheets[at]?.properties?.gridProperties;
  const header = async (world: FakeWorld, title: string, row: number, last: string) => {
    const body = await page(world, SPREADSHEET_A, [range(title, row, last, row)]);
    return body.sheets[0]?.data[0]?.rowData?.[0]?.values?.map((c) => c.formattedValue);
  };

  it('deletes a grid row and lowers rowCount, in this world only', async () => {
    const world = fake.world();
    world.deleteRow(KUNDER, '3');
    expect((await count(world, 0))?.rowCount).toBe(3399);
    expect((await header(world, 'Kunder', 3, 'A'))?.[0]).toBe('Kund 4');
    expect((await count(fake.world(), 0))?.rowCount).toBe(3400);
  });

  it('adds one field right of those that fields finds', async () => {
    const world = fake.world();
    world.addField(KUNDER);
    const head = (await header(world, 'Kunder', 2, 'Z')) ?? [];
    expect(head).toHaveLength(17);
    expect(head[16]).toBe('Nytt fält');
    expect((await header(world, 'Kunder', 3, 'Z'))?.[16]).toBe('Nytt 3');
    expect(await header(world, 'Kunder', 7, 'Z')).toBeUndefined();
    world.addField(`${SPREADSHEET_A}:14`);
    expect((await count(world, 4))?.columnCount).toBe(2);
    expect(await header(world, 'Dold', 1, 'B')).toEqual(['Gammal kund', 'Nytt fält']);
  });

  it('does nothing for change and expiry', async () => {
    const world = fake.world();
    const before = await ok(world, asking(SPREADSHEET_B, 'spreadsheet'));
    world.change(`${SPREADSHEET_B}:99`);
    world.expireMarks();
    world.expireCursors();
    expect(await ok(world, asking(SPREADSHEET_B, 'spreadsheet'))).toEqual(before);
  });
});

describe('edit', () => {
  const edited = async (
    req: RecordedRequest,
    change: Parameters<typeof fake.edit>[2],
  ): Promise<Body> => {
    const body = (await ok(fake.world(), req)) as unknown as JsonObject;
    return fake.edit(req, body, change) as unknown as Body;
  };
  const first = () => asking(SPREADSHEET_A, 'cells', [range('Kunder', 1, 'Z', 6)]);
  const later = () =>
    asking(SPREADSHEET_A, 'cells', [
      range('Kunder', 2, 'Z', 2),
      range('Kunder', 3, 'Z', 3),
      range('Kunder', 4, 'Z', 8),
    ]);

  it('shows the data rows only and writes the text back', async () => {
    const seen: JsonObject[] = [];
    const body = await edited(first(), {
      row: (row) => {
        seen.push(row);
        return { ...row, text: `${row.text}!` };
      },
    });
    expect(seen).toEqual([3, 4, 5, 6].map((n) => ({ rowNumber: n, text: `Kund ${n}` })));
    const cell = body.sheets[0]?.data[0]?.rowData?.[2]?.values?.[0];
    expect(cell).toEqual({
      effectiveValue: { stringValue: 'Kund 3!' },
      formattedValue: 'Kund 3!',
    });
    seen.length = 0;
    await edited(later(), {
      row: (row) => {
        seen.push(row);
        return row;
      },
    });
    expect(seen.map((row) => row.rowNumber)).toEqual([4, 5, 6, 8]);
  });

  it('writes a changed rowNumber into startRow as it is', async () => {
    let done = false;
    const body = await edited(later(), {
      row: (row) => {
        if (done) return row;
        done = true;
        return { ...row, rowNumber: '4\u0000' };
      },
    });
    expect(body.sheets[0]?.data.map((block) => block.startRow)).toEqual([1, 2, '4\u0000']);
  });

  it('noRows answers the request with the header alone, whatever the body', async () => {
    const other = (await ok(
      fake.world(),
      asking(SPREADSHEET_A, 'spreadsheet'),
    )) as unknown as JsonObject;
    const body = fake.edit(later(), other, { noRows: true }) as unknown as Body;
    const [head, last, rows] = body.sheets[0]?.data ?? [];
    expect(head?.startRow).toBe(1);
    expect(head?.rowData).toHaveLength(1);
    expect(last).toEqual({ startRow: 2 });
    expect(rows).toEqual({ startRow: 3 });
    const start = fake.edit(first(), other, { noRows: true }) as unknown as Body;
    expect(start.sheets[0]?.data[0]?.rowData?.map((r) => r.values?.length)).toEqual([
      undefined,
      15,
    ]);
  });

  it('noRows goes on below the grid, where a moved end leads the kit', () => {
    const far = asking(SPREADSHEET_A, 'cells', [
      range('Kunder', 2, 'Z', 2),
      range('Kunder', 2, 'Z', 2),
      range('Kunder', 3097, 'Z', 3865),
    ]);
    const body = fake.edit(far, {}, { noRows: true, next: '1006' }) as unknown as Body;
    const [head, last, rows] = body.sheets[0]?.data ?? [];
    expect(head?.rowData).toHaveLength(1);
    expect(last).toEqual(head);
    expect(rows).toEqual({ startRow: 3096 });
    expect(body.sheets[0]?.properties?.gridProperties?.rowCount).toBe(5_000_000);
  });

  it('next moves the end of the grid', async () => {
    const far = await edited(first(), { next: '1001' });
    expect(far.sheets[0]?.properties?.gridProperties?.rowCount).toBe(5_000_000);
    const address = 'https://foreign.example.test/v1/steal?cursor=x1';
    const list = await edited(asking(SPREADSHEET_A, 'spreadsheet'), { next: address });
    expect(list.sheets[0]?.properties?.gridProperties?.rowCount).toBe(address);
  });

  it('has the names of free text and of ids', () => {
    expect(fake.freeText).toEqual(['stringValue', 'formattedValue']);
    expect(fake.ids).toEqual(['title', 'startRow']);
  });
});

describe('asked', () => {
  it('is the rows of the last range of a later page, else null', () => {
    const two = [range('Kunder', 2, 'Z', 2), range('Kunder', 21, 'Z', 789)];
    expect(fake.asked(asking(SPREADSHEET_A, 'cells', two))).toBe(769);
    expect(fake.asked(asking(SPREADSHEET_A, 'cells', [range('Kunder', 1, 'Z', 220)]))).toBeNull();
    expect(fake.asked(asking(SPREADSHEET_A, 'heads', two))).toBeNull();
    expect(fake.asked(asking(SPREADSHEET_A, 'spreadsheet'))).toBeNull();
  });
});
