// What a person sees of a workbook, for a reader that must not be told what nobody sees: hidden
// sheets, rows, columns and texts are gone, and of a large sheet come the first rows and the count of
// all. `readSource` reads them all, since an import wants them.
import { posix } from 'node:path';
import { type Archive, openArchive } from './archive.ts';
import { cutText } from './cells.ts';
import { CONTENT_TYPES, isArchive, isEncryptedPackage, isWorkbook, LOOK } from './detect.ts';
import { Budget, effectiveLimits, ReadStop } from './limits.ts';
import { failure } from './read.ts';
import {
  DEFAULT_READ_LIMITS,
  type ReadErrorCode,
  type ReadLimits,
  type ReadNotice,
} from './result.ts';
import { cover } from './shown-merges.ts';
import { readSpreadsheet } from './shown-ods.ts';
import { CountStop, type ScanBudget, type SharedRef, ShownScan } from './shown-sheet.ts';
import { type Font, ShownStyles, setFont } from './shown-styles.ts';
import { answer } from './shown-tables.ts';
import type { SourceTable } from './table.ts';
import { type Outline, Parts, readOutline, relationsOf, TYPES } from './xlsx.ts';
import { isTextOf } from './xlsx-sheet.ts';
import { joinedText, unescaped } from './xml.ts';

export interface ShownTable extends SourceTable {
  /** Data rows of the sheet that are shown and hold a value, also those not kept in `rows`. */
  count: number;
  /** False when a limit ended the count: there are at least `count`. */
  isCounted: boolean;
}

export type ShownSheets =
  | {
      ok: true;
      kind: 'xlsx' | 'ods';
      /** The shown sheets with a value, in their order; none when everything is hidden. */
      tables: ShownTable[];
      /** Shown sheets with a value beyond `keep.tables`, and sheets no one looked at because a limit came first. */
      more: number;
      unread: number;
      /** What was left out because no person sees it, as far as rows were kept; only what holds a value counts. */
      hidden: { sheets: number; rows: number; columns: number; cells: number };
      notices: ReadNotice[];
    }
  | { ok: false; code: ReadErrorCode; detail?: string };

/**
 * The limits of this function, lower than those of `readSource` since its caller reads a file while
 * a person waits: the slowest hostile file takes about 0.7 s alone and 128 MB.
 */
const SHOWN_LIMITS: Readonly<ReadLimits> = Object.freeze({
  ...DEFAULT_READ_LIMITS,
  /** 60,000 rows of 10 columns are 24 to 28 MB; 80 MB of the slowest XML are read in 0.5 s. */
  maxUnpackedBytes: 80_000_000,
  maxEntries: 1_000,
  maxTables: 100,
  /** Built in 0.2 to 0.35 s. */
  maxCells: 100_000,
  /** More of a cell is not of use to a reader of a table. */
  maxCellChars: 2_000,
});
/**
 * The longest text of XML: a cell of Excel has 32,767 characters, each at most 8 when escaped. One
 * of 16 million escaped characters took 1.6 s and 600 MB,
 * and one of 260,000 held the process for 80 ms.
 */
const LONGEST_TOKEN = 524_288;
/** Elements of all parts together. */
const MOST_ELEMENTS = 1_600_000;
/**
 * What one read may cost, in units of some 0.1 us, whatever it is spent on: styles, kept cells, the
 * count or the bytes themselves. Shares of their own were spent one after the other, and a file that
 * used each took 1.5 s.
 */
const WORK = 5_700_000;
/**
 * The units of each, measured. The names of ODS are five times as long and are looked up by their
 * name space. `byte` is for unpacking, checking and decoding, `countedByte` for those of counted
 * rows, whose text is searched too (`thin`), and `cell` for a kept one, until it stands in the
 * answer. `rest` and `restElements` are what the sheets leave to what is read behind them: to the
 * shared texts of a workbook, and to a look at the styles of the sheets behind a limit. 60,000 rows of
 * 10 columns of a workbook are 1.26 million elements.
 */
const UNITS = {
  xlsx: {
    element: 2.5,
    step: 1,
    byte: 1 / 64,
    countedByte: 1 / 64,
    cell: 10,
    rest: 1_000_000,
    restElements: 300_000,
  },
  ods: {
    element: 5.6,
    step: 1,
    byte: 1 / 45,
    countedByte: 1 / 22,
    cell: 14,
    rest: 50_000,
    restElements: 0,
  },
};

class ShownBudget extends Budget implements ScanBudget {
  override readonly longestToken = LONGEST_TOKEN;
  /** Larger pieces are unpacked in half the time. */
  override readonly pieceBytes = 33_792;
  isCounting = false;
  #units: (typeof UNITS)['xlsx'] = UNITS.xlsx;
  #elements = MOST_ELEMENTS;
  #left = WORK;
  /** Of what is left, what the rest of the open part costs: it is read to its end. */
  #ahead = 0;
  #isLast = false;

  setKind(kind: keyof typeof UNITS): void {
    this.#units = UNITS[kind];
  }

  startLast(): void {
    this.isCounting = false;
    this.#isLast = true;
  }

  #stop(detail: string): ReadStop {
    return new (this.isCounting ? CountStop : ReadStop)('too_many_cells', detail);
  }

  #spend(units: number): void {
    const rest = this.#isLast ? 0 : this.#units.rest;
    if (!(units <= this.#left - this.#ahead - rest)) throw this.#stop('steps');
    this.#left -= units;
  }

  override startPart(declared: number): void {
    // The shared texts are read as far as they are wanted.
    this.#ahead = this.#isLast ? 0 : declared * this.#units.byte;
  }

  override takeBytes(n: number): void {
    super.takeBytes(n);
    const { byte, countedByte } = this.#units;
    this.#ahead = Math.max(this.#ahead - n * byte, 0);
    this.#left -= n * (this.isCounting ? countedByte : byte);
  }

  override takeElements(n: number): void {
    const rest = this.#isLast ? 0 : this.#units.restElements;
    if (n > this.#elements - rest) throw this.#stop('elements');
    this.#spend(n * this.#units.element);
    this.#elements -= n;
  }

  override takeSteps(n: number): void {
    this.#spend(n * this.#units.step);
  }

  override takeCells(n: number): void {
    super.takeCells(n);
    this.#spend(n * this.#units.cell);
  }
}

/** The signature of a compound file, which a workbook with a password is. */
const COMPOUND = [0xd0, 0xcf, 0x11, 0xe0];

/** What the part `mimetype` of an OpenDocument spreadsheet says. */
const SPREADSHEET = 'application/vnd.oasis.opendocument.spreadsheet';

/** The archive of a workbook or a spreadsheet, or why the bytes are none. */
async function workbookOf(
  bytes: Uint8Array,
  budget: Budget,
): Promise<{ kind: 'xlsx' | 'ods'; archive: Archive } | ReadErrorCode> {
  if (!bytes.length) return 'empty';
  if (!isArchive(bytes)) {
    const isCompound = COMPOUND.every((byte, i) => bytes[i] === byte);
    return isCompound && isEncryptedPackage(bytes) ? 'encrypted' : 'unknown_format';
  }
  const archive = await openArchive(bytes, budget);
  const types = archive.entries.find(({ name }) => name === CONTENT_TYPES);
  if (types && isWorkbook(await archive.unpack(types, LOOK))) return { kind: 'xlsx', archive };
  const type = archive.entries.find(({ name }) => name === 'mimetype');
  const said = type && Buffer.from(await archive.unpack(type, LOOK)).toString('latin1');
  return said?.trim() === SPREADSHEET ? { kind: 'ods', archive } : 'unknown_format';
}

/** A sheet as it was scanned, before the shared texts are known. */
interface Scanned {
  sheet: Outline['sheets'][number];
  scan: ShownScan;
  isCounted: boolean;
}

/** Thrown after the piece in which a sheet that is only looked at showed a value. */
class Found {
  readonly found = true;
}

/** A shared text: its runs, each with the font it says itself. */
type Runs = { text: string; font: Font | undefined }[];

/** Thrown once the last wanted text is read. */
class Done {
  readonly done = true;
}

/** Of a text so much is kept, which is more than a cell gives out, also when each character is `_x0041_`. */
const longestEscaped = (budget: Budget): number => 7 * (budget.limits.maxCellChars + 1);

/** A shared text without runs, as Excel and LibreOffice write it. */
const PLAIN_TEXT = /<si><t(?: xml:space="preserve")?>[^<]*<\/t><\/si>/y;
/** Stands for the texts that were left out. */
const SKIPPED = 'erp-skipped';

/**
 * Leaves the plain texts out that nobody wants: a sorted sheet names the last of 600,000 in its first
 * rows. The numbers of the others must not change, so none is left out behind a comment or a CDATA
 * section, in which a text would be none.
 */
class Skipper {
  /** For each `SKIPPED` how many texts it stands for. */
  readonly counts: number[] = [];
  readonly #wanted: ReadonlySet<number>;
  #isOff = false;

  constructor(wanted: ReadonlySet<number>) {
    this.#wanted = wanted;
  }

  /** `next` is the number of the next text. */
  thin(xml: string, next: number): string {
    this.#isOff ||= /<!|<\?(?!xml )/.test(xml) || xml.includes(SKIPPED);
    if (this.#isOff) return xml;
    let out = '';
    let from = 0;
    let index = next;
    for (let at = xml.indexOf('<si'); at >= 0; ) {
      let end = at;
      let count = 0;
      PLAIN_TEXT.lastIndex = at;
      while (!this.#wanted.has(index + count) && PLAIN_TEXT.test(xml)) {
        end = PLAIN_TEXT.lastIndex;
        count++;
      }
      if (count) {
        out += `${xml.slice(from, at)}<${SKIPPED}/>`;
        this.counts.push(count);
        index += count;
        from = end;
      }
      // One that is wanted or has runs, or another element of such a name, is left to the parser.
      const isText = /^<si[\s/>]/.test(xml.slice(end, end + 4));
      if (isText) index++;
      at = xml.indexOf('<si', isText ? end + 3 : Math.max(end, at + 1));
    }
    return from ? out + xml.slice(from) : xml;
  }
}

/** The shared texts with these numbers; reading ends with the last of them. */
async function readShared(
  parts: Parts,
  part: string,
  wanted: ReadonlySet<number>,
  budget: Budget,
): Promise<Map<number, Runs>> {
  const longest = longestEscaped(budget);
  const texts = new Map<number, Runs>();
  let last = 0;
  for (const index of wanted) last = Math.max(last, index);
  let index = -1;
  let runs: Runs | undefined;
  const skipper = new Skipper(wanted);
  try {
    await parts.read(part, {
      thin: (xml) => skipper.thin(xml, index + 1),
      open(name, parent, attribute) {
        if (name === SKIPPED) {
          const count = skipper.counts.shift() ?? 0;
          budget.takeSteps(count);
          index += count;
        } else if (name === 'si') {
          index++;
          runs = wanted.has(index) ? [] : undefined;
        } else if (!runs) return;
        else if (name === 'r' && parent === 'si') runs.push({ text: '', font: undefined });
        else if (name === 'rPr' && parent === 'r') {
          const run = runs.at(-1);
          if (run) run.font = {};
        } else if (parent === 'rPr') {
          const font = runs.at(-1)?.font;
          if (font) setFont(font, name, attribute);
        }
      },
      text(text, name, parent) {
        if (!runs || !isTextOf('si', name, parent)) return;
        if (parent === 'si') runs.push({ text: cutText(text, longest), font: undefined });
        else {
          const run = runs.at(-1);
          if (run && run.text.length < longest)
            run.text = joinedText(run.text, cutText(text, longest));
        }
      },
      close(name) {
        if (name !== 'si') return;
        if (runs) texts.set(index, runs);
        runs = undefined;
        if (index >= last) throw new Done();
      },
    });
  } catch (error) {
    if (!(error instanceof Done)) throw error;
  }
  return texts;
}

/** So many characters of a shared text are a step for each style it is shown in. */
const CHARACTERS_A_STEP = 50;

/** What a cell shows of its shared text; `null` for no value and `false` when all of it is hidden. */
function resolver(texts: Map<number, Runs>, styles: ShownStyles, budget: Budget) {
  type Text = { text: string; isCut: boolean } | null | false;
  const longest = longestEscaped(budget);
  /** By number and style: many cells name one text. */
  const known = new Map<string, Text>();
  return ({ index, style }: SharedRef): Text => {
    const key = `${index} ${style}`;
    let found = known.get(key);
    if (found !== undefined) return found;
    const runs = texts.get(index) ?? [];
    const background = styles.background(style);
    const own = styles.fontOf(style);
    let joined = '';
    let isHidden = false;
    for (const { text, font } of runs) {
      budget.takeSteps(1 + Math.ceil(text.length / CHARACTERS_A_STEP));
      if (!text) continue;
      // The rest would be cut.
      if (joined.length >= longest) break;
      if (styles.isSeen(font ?? own, background)) joined = joinedText(joined, text);
      else isHidden = true;
    }
    const whole = unescaped(joined, budget);
    const short = cutText(whole, budget.limits.maxCellChars);
    found = short ? { text: short, isCut: short.length < whole.length } : isHidden ? false : null;
    known.set(key, found);
    return found;
  };
}

async function read(input: {
  bytes: Uint8Array;
  limits?: Partial<ReadLimits>;
  keep?: { rows: number; tables: number };
}): Promise<ShownSheets> {
  const { bytes, keep } = input;
  const budget = new ShownBudget(effectiveLimits(input.limits, SHOWN_LIMITS));
  budget.checkFile(bytes.length);
  const file = await workbookOf(bytes, budget);
  if (typeof file === 'string') return { ok: false, code: file };
  const { archive } = file;
  budget.setKind(file.kind);
  if (file.kind === 'ods') return readSpreadsheet(archive, budget, keep);

  const parts = new Parts(archive, budget);
  const root = parts.has('/_rels/.rels') ? await relationsOf(parts, '/') : undefined;
  const main = root?.byType.get('officeDocument') ?? '/xl/workbook.xml';
  const { sheets, is1904 } = await readOutline(parts, main, archive.entries.length, budget);
  const relations = await relationsOf(parts, main, new Set(sheets.map(({ id }) => id)), [
    ...TYPES,
    'theme',
  ]);
  const besides = (type: string, file: string): string | undefined => {
    const usual = posix.join(posix.dirname(main), file);
    return relations.byType.get(type) ?? (parts.has(usual) ? usual : undefined);
  };
  const styles = new ShownStyles(budget);
  const stylesPart = besides('styles', 'styles.xml');
  if (stylesPart) await parts.read(stylesPart, styles);
  const themePart = besides('theme', 'theme/theme1.xml');
  if (themePart) await parts.read(themePart, styles.theme);

  const book = { budget, styles, is1904 };
  const scanned: Scanned[] = [];
  const hidden = { sheets: 0, rows: 0, columns: 0, cells: 0 };
  let kept = 0;
  let more = 0;
  let unread = 0;
  for (const [i, sheet] of sheets.entries()) {
    const relation = relations.byId.get(sheet.id);
    if (!relation) throw new ReadStop('corrupt');
    // A sheet of another kind, such as a chart, has no cells.
    if (!relation.isWorksheet) continue;
    const isLook = sheet.isHidden || (keep !== undefined && kept >= keep.tables);
    const scan = new ShownScan(
      book,
      isLook ? null : (keep?.rows ?? Number.POSITIVE_INFINITY),
      sheet.isHidden,
    );
    budget.isCounting = isLook;
    let stop: CountStop | undefined;
    try {
      // Not from within the piece, whose elements would then not be counted.
      await parts.read(relation.part, scan, async () => {
        if (scan.isFound) throw new Found();
      });
    } catch (error) {
      if (error instanceof Found) {
        if (sheet.isHidden) hidden.sheets++;
        else more++;
        continue;
      }
      if (!(error instanceof CountStop)) {
        // The cells are used up: the sheets before this one are given, and it is none of them.
        const isFull = error instanceof ReadStop && error.code === 'too_many_cells';
        if (!keep || !isFull || !scanned.some(({ scan: { rows } }) => rows.length)) throw error;
        unread += sheets.slice(i).filter((s) => !s.isHidden).length;
        break;
      }
      stop = error;
    } finally {
      budget.isCounting = false;
    }
    if (stop && !scan.rows.length) {
      if (!scanned.some(({ scan: { rows } }) => rows.length)) throw stop;
      unread += sheets.slice(i).filter((s) => !s.isHidden).length;
      break;
    }
    if (isLook) continue;
    if (stop) scan.endSearch();
    for (const range of scan.merges) scan.hiddenCells += cover(scan.rows, range, budget);
    scan.merges.length = 0;
    scanned.push({ sheet, scan, isCounted: !stop });
    if (scan.isFirm) kept++;
    if (stop) {
      unread += sheets.slice(i + 1).filter((s) => !s.isHidden).length;
      break;
    }
  }

  budget.startLast();
  const wanted = new Set<number>();
  for (const { scan } of scanned)
    for (const { values } of scan.rows)
      for (const value of values) if (value && typeof value !== 'string') wanted.add(value.index);
  const sharedPart = besides('sharedStrings', 'sharedStrings.xml');
  const texts =
    wanted.size && sharedPart
      ? await readShared(parts, sharedPart, wanted, budget)
      : new Map<number, Runs>();
  const resolve = resolver(texts, styles, budget);

  const list = scanned.map(({ sheet, scan, isCounted }) => ({
    name: sheet.name,
    isNameCut: sheet.isCut,
    scan,
    isCounted,
  }));
  return answer('xlsx', list, resolve, { hidden, more, unread }, keep, budget);
}

/**
 * What a person sees of a workbook. Without `keep` every row and table is kept; `limits` may only
 * lower the limits of this function. Never throws for bad input.
 */
export async function readShownSheets(input: {
  bytes: Uint8Array;
  limits?: Partial<ReadLimits>;
  keep?: { rows: number; tables: number };
}): Promise<ShownSheets> {
  try {
    return await read(input);
  } catch (error) {
    return failure(error);
  }
}
