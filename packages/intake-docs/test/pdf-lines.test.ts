// @vitest-environment node
// The lines of a PDF (TIMPU1S07B): their order, text, places and roles, and a document read over
// several calls. Pages are made of runs here; the files are written here or made-up documents.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readHere } from '../src/core.ts';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { LINE_RULES, pageLines } from '../src/pdf/lines.ts';
import { type OpenPdf, openPdf } from '../src/pdf/open.ts';
import { restOf } from '../src/pdf/resume.ts';
import { RUN_RULES, readPage, type TextRun } from '../src/pdf/runs.ts';
import type { Emit } from '../src/process/entry.ts';
import { FrameReader, writeFrame } from '../src/process/frames.ts';
import { openReader } from '../src/process/parent.ts';
import { partMessages, type ReadTaskInput } from '../src/process/protocol.ts';
import { readDocument } from '../src/read.ts';
import { borderDocuments, documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import type {
  DocResult,
  DocResume,
  ReadDocument,
  ReaderProcess,
  ReaderRunner,
} from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';
import { PdfWriter, write } from './pdf-write.ts';

/** For what starts reading processes, as docs/DECISIONS.md allows. */
const SPAWN_TIMEOUT = 70_000;

// ---------- pages of runs ----------

const PAGE = { width: 600, height: 800 };

/** A run that begins at `x`; each character is half of its size wide. */
function run(text: string, x: number, y: number, size = 10, width = (text.length * size) / 2) {
  const box = {
    x0: x,
    y0: y - RUN_RULES.above * size,
    x1: x + width,
    y1: y + RUN_RULES.below * size,
  };
  const dir = /[\u0590-\u08ff]/.test(text) ? ('rtl' as const) : ('ltr' as const);
  return { text, box, height: size, baseline: y, dir } satisfies TextRun;
}

/** `count` lines of prose, named `A1`, `A2` and on. */
const prose = (name: string, count: number, x: number, y = 100, words = 'and more words of it') =>
  Array.from({ length: count }, (_, i) => run(`${name}${i + 1} ${words}`, x, y + 12 * i));
const names = (name: string, count: number, from = 1) =>
  Array.from({ length: count }, (_, i) => `${name}${from + i}`);

const linesOf = (runs: TextRun[]) => pageLines({ ...PAGE, runs });
const texts = (runs: TextRun[]) => linesOf(runs).map(({ text }) => text);
/** The first word of every run, line by line. */
const firsts = (runs: TextRun[]) =>
  linesOf(runs).map((line) => line.runs.map(({ text }) => text.split(' ')[0]).join(' '));

describe('the order of lines', () => {
  it('without a gutter: from top to bottom, a row of runs from left to right', () => {
    expect(
      texts([
        run('9.40', 400, 100),
        run('second', 50, 112),
        run('hose', 50, 101),
        run('m', 300, 99),
      ]),
    ).toEqual(['hose m 9.40', 'second']);
  });

  it('two columns: the left one whole first, a heading over both before them, a text under both after', () => {
    const title = run('A heading that stands over both of the columns', 120, 80, 14);
    const under = run(`${'words '.repeat(16)}`.trim(), 50, 190);
    expect(firsts([title, ...prose('A', 7, 50), ...prose('B', 6, 320), under])).toEqual([
      'A',
      ...names('A', 7),
      ...names('B', 6),
      'words',
    ]);
  });

  it('two columns whose lines stand at other heights, the right one beginning first', () => {
    expect(firsts([...prose('A', 9, 50, 106), ...prose('B', 9, 320, 100)])).toEqual([
      ...names('A', 9),
      ...names('B', 9),
    ]);
  });

  it('three columns', () => {
    const three = [40, 230, 420].flatMap((x, i) => prose('ABC'[i] as string, 6, x, 100 + 5 * i));
    expect(firsts(three)).toEqual([...names('A', 6), ...names('B', 6), ...names('C', 6)]);
  });

  it('three columns, a heading over two of them', () => {
    const three = [40, 230, 420].flatMap((x, i) => prose('ABC'[i] as string, 6, x));
    const over = run('Over the first two of three columns here', 90, 86);
    expect(firsts([over, ...three])).toEqual([
      'Over',
      ...names('A', 6),
      ...names('B', 6),
      ...names('C', 6),
    ]);
  });

  it('three columns, one of which ends too soon to be one', () => {
    const three = [...prose('A', 8, 40), ...prose('B', 8, 230), ...prose('C', 3, 420)];
    expect(firsts(three)).toEqual([
      ...names('A', 8),
      ...['B1 C1', 'B2 C2', 'B3 C3'],
      ...names('B', 5, 4),
    ]);
  });

  it('columns again under a line that runs over both', () => {
    const over = run(`over ${'words '.repeat(16)}`.trim(), 50, 172);
    const two = (y: number, a: string, b: string) => [
      ...prose(a, 5, 50, y),
      ...prose(b, 5, 320, y),
    ];
    expect(firsts([...two(100, 'A', 'B'), over, ...two(190, 'C', 'D')])).toEqual([
      ...names('A', 5),
      ...names('B', 5),
      'over',
      ...names('C', 5),
      ...names('D', 5),
    ]);
  });

  it('four lines side by side are no columns, five are', () => {
    const two = (count: number) => [...prose('A', count, 50), ...prose('B', count, 320)];
    expect(firsts(two(4))).toEqual(['A1 B1', 'A2 B2', 'A3 B3', 'A4 B4']);
    expect(firsts(two(5))).toEqual([...names('A', 5), ...names('B', 5)]);
    // A gutter is as long as the shorter of the two.
    expect(firsts([...prose('A', 9, 50), ...prose('B', 4, 320)]).slice(3, 6)).toEqual([
      'A4 B4',
      'A5',
      'A6',
    ]);
  });

  it('justified lines come in several runs and are columns all the same', () => {
    const wide = (name: string, x: number) =>
      Array.from({ length: 6 }, (_, i) => {
        const words = [`${name}${i + 1}`, 'set', 'wide', 'to', 'the', 'edge'];
        const parts = [words.slice(0, 2 + (i % 3)), words.slice(2 + (i % 3))];
        const [one, two] = parts.map((part) => part.join(' ')) as [string, string];
        return [run(one, x, 100 + 12 * i), run(two, x + 125 - 5 * two.length, 100 + 12 * i)];
      }).flat();
    expect(texts([...wide('A', 50), ...wide('B', 320)])).toEqual([
      ...names('A', 6).map((name) => `${name} set wide to the edge`),
      ...names('B', 6).map((name) => `${name} set wide to the edge`),
    ]);
  });

  it('the rows of a table stay lines, also with words in most columns', () => {
    const rows = names('T', 9).flatMap((name, i) => [
      run(name, 50, 100 + 15 * i),
      run('Claw hammer with a long handle', 120, 100 + 15 * i),
      run('kept in the shed behind the shop', 330, 100 + 15 * i),
      run('9.40', 540, 100 + 15 * i),
    ]);
    expect(firsts(rows)).toEqual(names('T', 9).map((name) => `${name} Claw kept 9.40`));
  });

  it('columns under a table whose cells stand over the same gutter', () => {
    const table = [...prose('T', 8, 50, 100, 'hose'), ...prose('U', 8, 320, 100, 'each')];
    const columns = [...prose('A', 6, 50, 240), ...prose('B', 6, 320, 240)];
    expect(firsts([...table, ...columns])).toEqual([
      ...names('T', 8).map((name, i) => `${name} U${i + 1}`),
      ...names('A', 6),
      ...names('B', 6),
    ]);
  });

  it('a list in one column stays with its marks, and so do lists in two', () => {
    const list = (name: string, x: number) =>
      prose(name, 6, x + 15).flatMap((one, i) => [run('•', x, 100 + 12 * i), one]);
    const marked = (name: string) => names(name, 6).map((one) => `• ${one}`);
    expect(firsts(list('A', 50))).toEqual(marked('A'));
    expect(firsts([...list('A', 50), ...list('B', 320)])).toEqual([...marked('A'), ...marked('B')]);
  });

  it('the head and the foot of the page belong to no column', () => {
    const columns = [...prose('A', 6, 50), ...prose('B', 6, 320)];
    const page = [
      run('Harbour', 50, 40),
      run('2026', 500, 40),
      ...columns,
      run('Printed', 50, 760),
      run('7', 302, 760, 10, 5),
      run('page', 500, 760),
    ];
    expect(firsts(page)).toEqual([
      'Harbour 2026',
      ...names('A', 6),
      ...names('B', 6),
      'Printed 7 page',
    ]);
  });

  it('a page from right to left: its right column first', () => {
    const words = 'كلمات في سطر من النص';
    const page = [...prose('A', 6, 50, 100, words), ...prose('B', 6, 320, 100, words)];
    const over = run('عنوان فوق العمودين معا في الصفحة كلها', 200, 80, 12);
    expect(texts([over, ...page])).toEqual([
      over.text,
      ...names('B', 6).map((name) => `${name} ${words}`),
      ...names('A', 6).map((name) => `${name} ${words}`),
    ]);
  });

  it('numbered lists from right to left in two columns stay with their marks', () => {
    const words = 'كلمات في سطر من النص';
    const list = (x: number, from: number, mark: (n: number) => string) =>
      Array.from({ length: 6 }, (_, i) => [
        run(words, x, 100 + 12 * i),
        run(mark(from + i), x + 130, 100 + 12 * i),
      ]).flat();
    const numbered = (sign: string) => names('', 12).map((n) => `${n}${sign} ${words}`);
    const dots = (n: number) => `.${n}`;
    const brackets = (n: number) => `(${n}`;
    expect(texts([...list(50, 7, dots), ...list(320, 1, dots)])).toEqual(numbered('.'));
    expect(texts([...list(50, 7, brackets), ...list(320, 1, brackets)])).toEqual(numbered(')'));
  });

  it('headings of their own stay with their columns, also with a wide gap under them', () => {
    const columns = [...prose('A', 6, 50), ...prose('B', 6, 320)];
    const [as, bs] = [names('A', 6), names('B', 6)];
    const heads = [run('Delivery', 50, 70, 15), run('Returns', 320, 70, 15)];
    expect(firsts([...heads, ...columns])).toEqual(['Delivery', ...as, 'Returns', ...bs]);
    // In the middle of their columns, under a line of the page.
    const middle = [run('Shop', 50, 30), run('Delivery', 80, 70, 15), run('Returns', 354, 70, 15)];
    expect(firsts([...middle, ...columns])).toEqual(['Shop', 'Delivery', ...as, 'Returns', ...bs]);
    // From right to left they end where their columns do.
    const words = 'كلمات في سطر من النص';
    const right = [...prose('A', 6, 50, 100, words), ...prose('B', 6, 320, 100, words)];
    const [one, two] = [run('تسليم', 402, 70, 15), run('إرجاع', 132, 70, 15)];
    expect(firsts([one, two, ...right])).toEqual([one.text, ...bs, two.text, ...as]);
    // A large line of the page with a part at each side is none of them.
    const title = [run('Harbour', 50, 70, 15), run('2026', 510, 70, 15)];
    expect(firsts([...title, ...columns])).toEqual(['Harbour 2026', ...as, ...bs]);
  });

  it('scripts written without spaces: columns of prose are read as such, a table is not', () => {
    const two = (left: string[], right: string[]) => [
      ...left.map((text, i) => run(text, 50, 100 + 12 * i)),
      ...right.map((text, i) => run(text, 320, 100 + 12 * i)),
    ];
    const thai = ['ร้านของเราขายสายยาง', 'รดน้ำต้นไม้และสีทาบ้าน', 'สำหรับทุกฤดูกาลและให้เช่า'];
    const left = [...thai, ...thai].map((text) => `ก${text}`);
    const right = [...thai, ...thai].map((text) => `ข${text}`);
    expect(texts(two(left, right))).toEqual([...left, ...right]);
    const chinese = Array.from({ length: 6 }, (_, i) => `${i}本店出售花园软管锤子和油漆`);
    expect(texts(two(chinese, chinese))).toEqual([...chinese, ...chinese]);
    const goods = ['花园软管', '羊角锤子', '油漆刷子', '不锈钢钉', '木工锯条'];
    const places = ['存放仓库', '门市陈列', '接受预订', '下周到货', '暂时缺货'];
    expect(texts(two(goods, places))).toEqual(goods.map((one, i) => `${one} ${places[i]}`));
  });

  it('text that is turned on the page comes last, each run as a line', () => {
    const turned = { ...run('Printed in 2026', 20, 100), baseline: 200 };
    turned.box = { x0: 20, y0: 100, x1: 30, y1: 200 };
    expect(texts([run('one', 50, 150), turned, run('two', 50, 200)])).toEqual([
      'one',
      'two',
      'Printed in 2026',
    ]);
  });

  it('a page of nothing has no lines', () => {
    expect(linesOf([])).toEqual([]);
  });
});

describe('a line', () => {
  const [price, hose, red] = ['السعر', 'خرطوم', 'أحمر'];

  it('from right to left joins its runs from the right', () => {
    const row = [
      run('9.40', 50, 100),
      run(red, 200, 100),
      run(hose, 300, 100),
      run('301', 500, 100),
    ];
    expect(texts(row)).toEqual([`301 ${hose} ${red} 9.40`]);
    // On such a page also a row without such letters.
    const numbers = [run('9.40', 50, 120), run('HP LaserJet', 200, 120), run('302', 500, 120)];
    expect(texts([...row, ...numbers, run(`${price} ${hose}`, 400, 60)])[2]).toBe(
      '302 HP LaserJet 9.40',
    );
  });

  it('is not turned by the Latin letters of an address', () => {
    const row = [run('huda.kateb@example.com', 50, 100), run(hose, 300, 100)];
    expect(texts(row)).toEqual([`${hose} huda.kateb@example.com`]);
  });

  it('with words of the other direction keeps their order', () => {
    const latin = [run('Adobe', 200, 100), run('11', 229, 100), run('Reader', 243, 100)];
    expect(texts([...latin, run(`${price} ${hose}`, 300, 100), run(red, 100, 100)])).toEqual([
      `${price} ${hose} Adobe 11 Reader ${red}`,
    ]);
    const row = [run('Garden hose:', 50, 100), run(red, 120, 100), run(hose, 145, 100)];
    expect(texts([...row, run('each', 300, 100)])).toEqual([`Garden hose: ${hose} ${red} each`]);
    // Too far from each other to be one text: cells of a table.
    const cells = [run('Hose and its name', 50, 100), run(red, 200, 100), run(hose, 300, 100)];
    expect(texts(cells)).toEqual([`Hose and its name ${red} ${hose}`]);
  });

  it('has the number of a list the right way round', () => {
    expect(linesOf([run('.1', 400, 100), run(hose, 300, 100)])[0]).toMatchObject({
      text: `1. ${hose}`,
      role: 'item',
    });
    expect(texts([run('(2', 400, 100), run(hose, 300, 100)])).toEqual([`2) ${hose}`]);
  });

  it('takes a raised or lowered text where it stands, never melted into a value', () => {
    const row = [
      run('Price', 50, 100),
      run('1', 75.5, 96, 8.3),
      run('100', 200, 100),
      run('2', 215.5, 102.5, 6),
      run('each', 300, 100),
    ];
    const lines = linesOf([...row, run('1 without VAT', 50, 700, 7)]);
    expect(lines.map(({ text }) => text)).toEqual(['Price 1 100 2 each', '1 without VAT']);
    expect(lines[0]?.box.y0).toBeCloseTo((100 - 8.2) / 800);
  });

  it('is not drawn into another by a large first letter, nor by small text under it', () => {
    const letter = run('O', 50, 124, 34);
    const beside = names('A', 3).map((name, i) =>
      run(`${name} beside the letter`, 68, 100 + 12 * i),
    );
    expect(texts([letter, ...beside])).toEqual([
      'A1 beside the letter',
      'A2 beside the letter',
      'O A3 beside the letter',
    ]);
    expect(texts([run('Soup', 50, 100), run('of peas', 50, 109, 7)])).toEqual(['Soup', 'of peas']);
  });

  it('has the box around its runs, in parts of the page and not beyond it', () => {
    const [line] = linesOf([run('Soup', 60, 100), run('120', 480, 101, 20)]);
    expect(line?.box.x0).toBeCloseTo(0.1);
    expect(line?.box.y0).toBeCloseTo((101 - 0.82 * 20) / 800);
    expect(line?.box.x1).toBeCloseTo(510 / 600);
    expect(line?.box.y1).toBeCloseTo((101 + 0.24 * 20) / 800);
    expect(linesOf([run('Cut away', -20, 2)])[0]?.box).toMatchObject({ x0: 0, y0: 0 });
  });

  it('has a role', () => {
    const usual = prose('Text', 4, 50, 300);
    const cases: [string, 'text' | 'heading' | 'item', number?][] = [
      ['Services', 'heading', 14],
      ['1. Services', 'heading', 12],
      ['Nearly', 'text', 11],
      ['• oak boards', 'item'],
      ['•oak boards', 'item'],
      ['- oak boards', 'item'],
      ['– oak boards', 'item'],
      ['* oak boards', 'item'],
      ['1. oak boards', 'item'],
      ['12) oak boards', 'item'],
      ['a) oak boards', 'item'],
      ['-5 degrees', 'text'],
      ['1.5 kg', 'text'],
      ['2026 was dry', 'text'],
      ['A. Holm', 'text'],
      ['-', 'text'],
    ];
    const found = cases.map(
      ([text, , size]) => linesOf([run(text, 50, 100, size), ...usual])[0] as { role: string },
    );
    expect(found.map(({ role }, i) => [cases[i]?.[0], role])).toEqual(
      cases.map(([text, role]) => [text, role]),
    );
    expect(LINE_RULES.heading).toBe(1.2);
  });
});

// ---------- documents ----------

type Limits = Partial<DocLimits>;
interface Read {
  document: ReadDocument;
  calls: number;
  resumes: DocResume[];
}

const found = (result: DocResult) => {
  if (!result.ok) throw new Error(`not read: ${result.code}`);
  return result;
};

/** Puts `parts` together as a caller does; equal notices of a page are one, with their sum. */
function together(parts: ReadDocument[]): ReadDocument {
  const notices = new Map<string, ReadDocument['notices'][number]>();
  for (const notice of parts.flatMap((part) => part.notices)) {
    const key = `${notice.code} ${notice.page}`;
    const known = notices.get(key);
    notices.set(
      key,
      known ? { ...notice, count: (known.count ?? 1) + (notice.count ?? 1) } : notice,
    );
  }
  return {
    format: 'pdf',
    pages: parts.flatMap(({ pages }) => pages),
    lines: parts.flatMap(({ lines }) => lines),
    tables: parts.flatMap(({ tables }) => tables),
    attachments: [],
    notices: [...notices.values()],
  };
}

/** The reader without a process of its own, for what needs none: it takes a job and answers in the
 * same frames. `onPage` hears of every finished page. */
function hereRunner(onPage: () => void = () => {}): ReaderRunner {
  return {
    start() {
      const jobs = new FrameReader(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
      let tell: (bytes: Uint8Array) => void = () => {};
      let end: () => void = () => {};
      const say = async (head: object) => {
        for (const piece of writeFrame(head)) tell(piece);
      };
      const refuse = () => Promise.reject(new Error('a PDF has none'));
      const emit: Emit = {
        format: (format) => say({ type: 'format', format }),
        async part(part) {
          for (const message of partMessages(part)) await say(message);
        },
        async page(page, next) {
          await say({ type: 'page', page, next });
          if (page) onPage();
        },
        attachment: refuse,
        picture: refuse,
      };
      setImmediate(() => say({ type: 'ready' }));
      return {
        async send(bytes) {
          jobs.push(bytes);
          const job = jobs.next();
          if (!job) return;
          const { input } = job.head as { input: ReadTaskInput };
          const outcome = await readHere({ ...input, bytes: job.bytes }, emit);
          await say(outcome ? { type: 'failed', ...outcome } : { type: 'done' });
        },
        onData: (listener) => {
          tell = listener;
        },
        pause: () => {},
        resume: () => {},
        onEnd: (listener) => {
          end = () => listener({ reason: 'ended' });
        },
        kill: () => end(),
      };
    },
  };
}

/** Reads a document to its end, in calls of `pagesPerCall` pages. */
async function readWhole(bytes: Uint8Array, own: Limits, runner = hereRunner()): Promise<Read> {
  const reader = openReader(runner, { ...DOC_LIMITS, ...own });
  const parts: ReadDocument[] = [];
  const resumes: DocResume[] = [];
  try {
    for (let resume: DocResume | null | undefined; resume !== null; ) {
      // As JSON, the way a caller keeps it.
      const back = resume && (JSON.parse(JSON.stringify(resume)) as DocResume);
      const result = found(await reader.run({ task: 'read', input: { bytes, resume: back } }));
      parts.push(result.document);
      resume = result.resume;
      if (resume) resumes.push(resume);
    }
  } finally {
    await reader.close();
  }
  return { document: together(parts), calls: parts.length, resumes };
}

/** `file` with every page that holds `mark` made one that pdf.js cannot find. */
function broken(file: Uint8Array, mark: string): Uint8Array {
  const bad = '<< /Type /Pages /Parent 2 0 R /Count 1 /Kids 7 >>';
  const text = Buffer.from(file).toString('latin1');
  const pages = text.replace(/<< \/Type \/Page [^\n]*/g, (page) =>
    page.includes(mark) ? bad.padEnd(page.length) : page,
  );
  return new Uint8Array(Buffer.from(pages, 'latin1'));
}

const BROKEN = { entries: '/Broken true' };

/** 27 pages: two columns, one that cannot be read, a picture, hidden text, an empty one. */
function longFile(): Uint8Array {
  const writer = new PdfWriter();
  const picture = `/XObject << /P ${writer.picture([200, 30, 30])} >>`;
  for (let page = 1; page <= 27; page++) {
    if (page === 3) writer.page('', BROKEN);
    else if (page === 5) {
      writer.page(`q 400 0 0 300 0 0 cm /P Do Q ${write('Scan', 20, 100)}`, { resources: picture });
    } else if (page === 8) writer.page('');
    else if (page % 6 === 0) {
      const lines = Array.from({ length: 6 }, (_, i) =>
        [20, 220]
          .map((x) => write(`Page ${page}, line ${i} of side ${x}`, x, 250 - 14 * i))
          .join(''),
      );
      writer.page(
        write(`Two columns stand on page ${page} under this`, 60, 270, '', 16) + lines.join(''),
      );
    } else {
      const hidden = page % 5 === 0 ? write('Planted', 20, 50, '3 Tr') : '';
      writer.page(
        write(`Page ${page}`, 20, 250, '', 18) +
          write('Words of the page that are long enough', 20, 200) +
          write(`\\225 item ${page}`, 20, 180) +
          hidden,
      );
    }
  }
  return broken(writer.bytes(), 'Broken');
}

describe('a document over several calls', () => {
  let whole: Read;
  let twos: Read;
  let ones: Read;
  let twentyFives: Read;
  /** Cut in the middle of page 4, in one call and in calls of 9 pages. */
  let cut: Read;
  let cutNines: Read;
  let aborted: DocResult;
  beforeAll(async () => {
    const bytes = longFile();
    const stop = new AbortController();
    whole = await readWhole(bytes, { pagesPerCall: 27 });
    twos = await readWhole(bytes, { pagesPerCall: 2 });
    ones = await readWhole(bytes, { pagesPerCall: 1 });
    twentyFives = await readWhole(bytes, {});
    cut = await readWhole(bytes, { pagesPerCall: 27, maxChars: 120 });
    cutNines = await readWhole(bytes, { pagesPerCall: 9, maxChars: 120 });
    const { signal } = stop;
    aborted = await readDocument(
      { bytes, signal },
      hereRunner(() => stop.abort()),
    );
  });

  it('has the pages, lines and notices of the file', () => {
    const { document, calls } = whole;
    expect(calls).toBe(1);
    expect(document.pages.map(({ page }) => page)).toEqual(
      Array.from({ length: 27 }, (_, i) => i + 1),
    );
    expect(document.pages.filter(({ kind }) => kind !== 'text')).toEqual([
      { page: 3, kind: 'empty', width: 0, height: 0 },
      { page: 5, kind: 'picture', width: 400, height: 300 },
      { page: 8, kind: 'empty', width: 400, height: 300 },
    ]);
    expect(document.notices).toEqual([
      { code: 'page_unread', page: 3 },
      ...[10, 15, 20, 25].map((page) => ({ code: 'hidden_text', page, count: 7 })),
    ]);
    expect(document.lines.map(({ line }) => line)).toEqual(document.lines.map((_, i) => i + 1));
    const on = (page: number) => document.lines.filter((line) => line.page === page);
    expect(on(1).map(({ text, role }) => [text, role])).toEqual([
      ['Page 1', 'heading'],
      ['Words of the page that are long enough', 'text'],
      ['• item 1', 'item'],
    ]);
    expect(on(6).map(({ text }) => text)).toEqual([
      'Two columns stand on page 6 under this',
      ...[20, 220].flatMap((x) => names('', 6, 0).map((i) => `Page 6, line ${i} of side ${x}`)),
    ]);
    for (const page of [3, 5, 8]) expect(on(page)).toEqual([]);
  });

  it('is the same in calls of 1, 2 and 25 pages', () => {
    expect([twos, ones, twentyFives].map(({ calls }) => calls)).toEqual([14, 27, 2]);
    expect(twos.document).toEqual(whole.document);
    expect(ones.document).toEqual(whole.document);
    expect(twentyFives.document).toEqual(whole.document);
  });

  it('keeps where to go on in a small state of plain numbers', () => {
    expect(twos.resumes[0]).toEqual({
      v: 1,
      page: 3,
      pages: 27,
      ended: 0,
      cells: 0,
      rest: { numbers: { line: 7, table: 1, chars: 104 } },
    });
  });

  it('is cut at the same character, and all that is left out counts at that page', () => {
    const chars = cut.document.lines.reduce((sum, { text }) => sum + text.length, 0);
    expect(chars).toBe(120);
    expect(cut.document.lines.at(-1)).toMatchObject({ page: 4, line: 8, text: 'Words of t' });
    expect(cut.document.pages).toHaveLength(27);
    const left = whole.document.lines.length - 7;
    expect(cut.document.notices).toContainEqual({ code: 'text_cut', page: 4, count: left });
    expect(cutNines.document).toEqual(cut.document);
  });

  it('gives no text in a later call whose `maxChars` is smaller than what was given', async () => {
    const [resume] = twos.resumes;
    const limits = { maxChars: 50, pagesPerCall: 2 };
    const next = found(await readDocument({ bytes: longFile(), resume, limits }, hereRunner()));
    expect(next.document.lines).toEqual([]);
    expect(next.document.notices).toContainEqual({ code: 'text_cut', page: 4, count: 3 });
  });

  it('ends with `time` when its signal is aborted', () => {
    expect(aborted).toEqual({ ok: false, code: 'time' });
  });
});

describe('a page that holds the process', { timeout: SPAWN_TIMEOUT }, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Four pages; the third would be drawn by a tree of forms that never comes to its end. */
  function file(): Uint8Array {
    const writer = new PdfWriter();
    const form = (resources: string, content: string) =>
      writer.stream(`/Type /XObject /Subtype /Form /BBox [0 0 9 9] ${resources}`, content);
    let tree = form('', '0 0 m n '.repeat(50));
    for (let i = 0; i < 7; i++) {
      tree = form(`/Resources << /XObject << /X ${tree} >> >>`, '/X Do '.repeat(20));
    }
    const resources = `/XObject << /X ${tree} >>`;
    const page = (text: string, more = '') =>
      writer.page(write(`${text} of four`, 20, 100) + more, { resources });
    page('One');
    page('Two');
    page('Three', '/X Do');
    page('Four');
    return writer.bytes();
  }

  /** The clocks of the caller stand still until the page before the third has come; then `ms` go
   * by at once. So the test does not hang on how fast the machine is. */
  function heldRunner(ms: number, waiting: ReaderProcess[]): ReaderRunner {
    return {
      start() {
        const one = waiting.shift();
        if (!one) throw new Error('more processes than the test needs');
        let waits = true;
        return {
          ...one,
          onData: (listener) =>
            one.onData(async (data) => {
              listener(data);
              if (!waits || !Buffer.from(data).includes('"next":{"page":3')) return;
              waits = false;
              // The caller takes one message at a time, each in a turn of its own.
              for (let i = 0; i < 100; i++) await new Promise((turn) => setImmediate(turn));
              vi.advanceTimersByTime(ms);
            }),
        };
      },
    };
  }

  it('is `page_unread`, and the pages after it are read; `maxMs` gives what was read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // Started together, as that takes most of the time.
    const input = {
      entry: new URL('../src/process/entry.ts', import.meta.url),
      maxMemory: DOC_LIMITS.maxMemory,
    };
    const base = nodeRunner();
    const waiting = Array.from({ length: 4 }, () => base.start(input));
    const bytes = file();
    const inOne = found(await readDocument({ bytes }, heldRunner(DOC_LIMITS.maxPageMs, waiting)));
    expect(inOne.resume).toBeNull();
    const { document } = inOne;
    expect(document.lines.map(({ line, page, text }) => [line, page, text])).toEqual([
      [1, 1, 'One of four'],
      [2, 2, 'Two of four'],
      [3, 4, 'Four of four'],
    ]);
    expect(document.pages[2]).toEqual({ page: 3, kind: 'empty', width: 0, height: 0 });
    expect(document.notices).toEqual([{ code: 'page_unread', page: 3 }]);

    // The call ends in the third page: the pages before it, and where to go on.
    const limits = { maxMs: 2_000 };
    const ended = found(await readDocument({ bytes, limits }, heldRunner(limits.maxMs, waiting)));
    expect(ended.document.pages.map(({ page }) => page)).toEqual([1, 2]);
    expect(ended.resume).toMatchObject({ page: 3, ended: 0 });

    // On in calls of one page: the third is ended, the fourth read.
    const parts = [ended.document];
    let resume = ended.resume;
    const runner = heldRunner(DOC_LIMITS.maxPageMs, waiting);
    while (resume) {
      const input = { bytes, resume, limits: { pagesPerCall: 1 } };
      // Only the page that holds needs a process that can be ended.
      const next = found(await readDocument(input, resume.page === 3 ? runner : hereRunner()));
      parts.push(next.document);
      resume = next.resume;
    }
    expect(parts).toHaveLength(3);
    expect(waiting).toEqual([]);
    expect(together(parts)).toEqual(document);
  });
});

describe('what a PDF can answer', () => {
  it('encrypted, corrupt, empty, too_many_pages; pages that cannot be read; a wrong state', async () => {
    const one = () => new PdfWriter().page(write('Seen', 20, 100));
    const [good, two] = [one().bytes(), one().page('').bytes()];
    const none = broken(new PdfWriter().page('', BROKEN).page('', BROKEN).bytes(), 'Broken');
    const numbers = { line: 2, table: 1, chars: 4 };
    const state = { v: 1, page: 2, pages: 2, ended: 0, cells: 0, rest: { numbers } };
    const inputs = [
      { bytes: one().bytes({ user: 'a', owner: 'b' }) },
      { bytes: new TextEncoder().encode('%PDF-1.7\nand nothing more') },
      { bytes: new PdfWriter().bytes() },
      { bytes: one().page('').page('').bytes() },
      { bytes: none },
      {
        bytes: broken(
          new PdfWriter()
            .page('', BROKEN)
            .page(write('Seen', 9, 9))
            .bytes(),
          'Broken',
        ),
      },
      { bytes: good, resume: state },
      { bytes: two, resume: { ...state, rest: { numbers: { ...numbers, line: 0 } } } },
      { bytes: two, resume: { ...state, page: 3 } },
      { bytes: two, resume: state },
    ];
    const results: DocResult[] = [];
    for (const input of inputs) {
      const resume = input.resume as DocResume | undefined;
      const all = { ...input, resume, limits: { maxPages: 2 } };
      results.push(await readDocument(all, hereRunner()));
    }
    expect(results.map((result) => (result.ok ? 'read' : result.code))).toEqual([
      'encrypted',
      'corrupt',
      'empty',
      'too_many_pages',
      'corrupt',
      'read',
      'corrupt',
      'corrupt',
      'read',
      'read',
    ]);
    expect(results[5]).toMatchObject({
      document: {
        lines: [{ line: 1, page: 2, text: 'Seen' }],
        notices: [{ code: 'page_unread', page: 1 }],
      },
      resume: null,
    });
  });

  it('a state is checked member by member', () => {
    const numbers = { line: 7, table: 2, chars: 40 };
    expect(restOf({ numbers, more: 1 })).toEqual({ numbers });
    const cut = { numbers: { ...numbers, cut: true }, cutPage: 3 };
    expect(restOf(cut)).toEqual(cut);
    const wrong = [
      null,
      'state',
      {},
      { numbers: null },
      { numbers: { ...numbers, line: 0 } },
      { numbers: { ...numbers, table: 1.5 } },
      { numbers: { ...numbers, chars: -1 } },
      { numbers: { ...numbers, chars: '40' } },
      { numbers: { ...numbers, cut: false } },
      { numbers, cutPage: 3 },
      { ...cut, cutPage: 0 },
    ];
    expect(wrong.map(restOf)).toEqual(wrong.map(() => null));
  });
});

describe('the made-up PDFs', () => {
  const plain = (text: string) => text.replace(/\s/g, '');

  // A case for each: read in one they took more than its 5 s.
  describe('have every value in one line, or wrapped in two neighbours, whose box holds it', () => {
    const pdfs = [...madeUpDocuments(), ...borderDocuments()].filter(
      ({ format, group }) => format === 'pdf' && (group === 'clean' || group === 'text'),
    );
    let [values, pages, ms, read] = [0, 0, 0, 0];
    it.each(pdfs.map((document) => [document.id, document] as const))('%s', async (_, document) => {
      const faults: string[] = [];
      const pdf = (await openPdf(documentBytes(document), DOC_LIMITS)) as OpenPdf;
      const byPage: ReturnType<typeof pageLines>[] = [];
      const numbers = document.tables.flatMap((one) => one.places.flat()).map((one) => one?.page);
      for (const page of new Set(numbers)) {
        if (page === undefined) continue;
        const found = await readPage(pdf, page);
        const start = performance.now();
        byPage[page - 1] = pageLines(found);
        ms += performance.now() - start;
        pages++;
      }
      await pdf.close();
      for (const { table, places } of document.tables) {
        table.rows.forEach((row, r) => {
          row.forEach((value, c) => {
            const place = places[r]?.[c];
            if (value === null || !place?.box) return;
            const { box } = place;
            const lines = byPage[place.page - 1] ?? [];
            const wanted = plain(value);
            /** Whether the box of `line` reaches over the place, from side to side. */
            const beside = ({ box: own }: (typeof lines)[number]) =>
              own.x0 <= box.x0 + 0.002 && own.x1 >= box.x1 - 0.002;
            const holds = lines.some((line, i) => {
              const text = plain(line.text);
              if (text.includes(wanted) && beside(line)) {
                if (line.box.y0 <= box.y0 + 0.002 && line.box.y1 >= box.y1 - 0.002) return true;
              }
              const next = lines[i + 1];
              if (!next || line.box.y0 > box.y0 + 0.002 || next.box.y1 < box.y1 - 0.002)
                return false;
              const rest = plain(next.text);
              const isWrapped = Array.from(wanted).some(
                (_, at) =>
                  at > 0 && text.includes(wanted.slice(0, at)) && rest.includes(wanted.slice(at)),
              );
              return isWrapped && [line, next].some(beside);
            });
            values++;
            if (!holds) faults.push(`${document.id} ${r} ${c} ${value}`);
          });
        });
      }
      expect(faults).toEqual([]);
      read++;
    });

    it('and none is left out', () => {
      console.log(`Speed lines: ${(ms / pages).toFixed(2)} ms a page`);
      expect(pdfs.length).toBeGreaterThan(0);
      expect(read).toBe(pdfs.length);
      expect(values).toBeGreaterThan(1_500);
    });
  });
});
