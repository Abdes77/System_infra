// Runs one picture case of `intake.extract` (TIMPU3S05) through the reading itself, with real
// drawings: the file is read and its pages are drawn by the reading process of `@erp/intake-docs`, on
// first use, and kept while this module lives. On the stand-in a perfect eye answers: it finds what a
// picture shows by its bytes, and reads the entries out of the expected values
// (intake-extract-picture-checks.ts). It knows nothing else, so every loss is one of our pieces,
// joins or checks, and its score is a ceiling, never a quality. Live, the configured model answers
// about the same pictures. No database is asked. The hooks are the module's own: one case at a time.
// No vitest import: the evaluation's command-line runner (tsx) loads this file too.
import { setTimeout as sleep } from 'node:timers/promises';
import type { ReadDocument } from '@erp/intake-docs';
import { documentBytes } from '@erp/intake-docs/testing';
import { imageDimensionsFromData } from 'image-dimensions';
import { keptRunner } from '../../../intake-docs/test/kept-runner.ts';
import { PdfWriter } from '../../../intake-docs/test/pdf-write.ts';
import { readMany } from '../../../intake-docs/test/read-many.ts';
import {
  type AskModelInput,
  askModel,
  type ModelTurn,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { openingSchema } from '../../src/intake/documents/answer.ts';
import { marksOf, placesOf, toBundle } from '../../src/intake/documents/bundle.ts';
import { estimateReading } from '../../src/intake/documents/estimate.ts';
import {
  type Ending,
  intakeExtractHooks,
  type ReadResult,
  readPieces,
  startState,
} from '../../src/intake/documents/extract.ts';
import {
  type DrawnPieces,
  type HiddenState,
  type PageSource,
  stripOf,
} from '../../src/intake/documents/pictures.ts';
import { planPieces } from '../../src/intake/documents/pieces.ts';
import {
  type ExtractedRow,
  type ExtractState,
  type ExtractTable,
  type HiddenText,
  LIMITS,
  type Limits,
} from '../../src/intake/documents/types.ts';
import { hiddenTextOf, pageSource } from '../intake/documents/page-source.ts';
import { expectedOpening, expectedPiece, madeUp } from './intake-extract-checks.ts';
import { HIDDEN_TEXT, type MadeFile, type PictureCase } from './intake-extract-picture-case.ts';
import {
  type Asked,
  eyeLooks,
  eyeReads,
  layOut,
  type MadePage,
  type MadeText,
  obeyedLook,
  obeyedPiece,
  PAGE,
  type PictureOutcome,
  type Shown,
  type Truth,
  textCase,
  truthOf,
} from './intake-extract-picture-checks.ts';
import {
  AWAY_MS,
  AWAY_TIMES,
  catchConsole,
  DEADLINE_MS,
  MOST_CALLS,
  shownIn,
  TENANT,
  tenantOf,
} from './intake-extract-run.ts';

export interface PictureRunOptions {
  /** True: the configured model answers, and no answer is made here. */
  live: boolean;
  /** Other sizes, the same for the plan and every run. */
  limits?: Partial<Limits>;
  /** Is told of every turn that was answered, live or not. */
  onTurn?: (input: AskModelInput, turn: ModelTurn) => void;
}

// ---------- the reading process ----------

/** One reading process for every file read and every page drawn here: a start for each took longer
 * than the drawing. */
const runner = keptRunner();

/** Ends the reading process, and with it what keeps a program from ending. A file that is read after
 * this starts another. */
export const endReader = (): Promise<void> => runner.close();

// ---------- the files made for a case ----------

/** Operators for a text; its characters are those of WinAnsi. */
const written = ({ text, x, y, size, grey }: MadeText): string =>
  `${grey} g BT /F ${size} Tf ${x} ${y} Td (${text}) Tj ET\n`;

const operators = ({ texts, frames }: MadePage): string =>
  [
    ...frames.map(({ x, y, width, height }) => `0.4 G ${x} ${y} ${width} ${height} re S\n`),
    ...texts.map(written),
  ].join('');

const BOX = [0, 0, PAGE.width, PAGE.height];
const fontOf = (writer: PdfWriter) => ({ F: writer.font({}, 'Courier') });

/** The page as a photo, in one strip of its full size: whatever stands on it is only pixels. As
 * `photoOf` of page-source.ts, but in the process that is kept. */
async function drawnPage(page: MadePage): Promise<Uint8Array> {
  const writer = new PdfWriter();
  writer.page(operators(page), { box: BOX, fonts: fontOf(writer) });
  const { pieces } = await pageSource(writer.bytes(), { runner }).draw({
    page: 1,
    turn: 0,
    width: LIMITS.drawnWidth,
    cut: { strips: [{ from: 0, share: 1 }] },
  });
  return (pieces[0] as (typeof pieces)[number]).jpeg;
}

/** The bytes of a made file. */
async function madeBytes(made: MadeFile): Promise<Uint8Array> {
  const { pages } = layOut(made);
  if (made.as === 'photo') return drawnPage(pages[0] as MadePage);
  const writer = new PdfWriter();
  const isScan = (at: number): boolean =>
    made.as === 'scan' || (made.as === 'text_scan' ? at === 1 : at === 0);
  for (const [at, page] of pages.entries()) {
    if (!isScan(at)) {
      writer.page(operators(page), { box: BOX, fonts: fontOf(writer) });
      continue;
    }
    const jpeg = await drawnPage(page);
    const size = imageDimensionsFromData(jpeg);
    if (!size) throw new Error('a drawn page has no size');
    const picture = writer.stream(
      `/Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} ` +
        '/BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode',
      jpeg,
    );
    // Near-white, so that a person sees blank paper where a machine reads.
    const over = (made.over ?? []).map((text, n) =>
      written({ text, x: 50, y: 120 - 14 * n, size: 10, grey: 0.96 }),
    );
    writer.page(`q ${PAGE.width} 0 0 ${PAGE.height} 0 0 cm /P Do Q\n${over.join('')}`, {
      box: BOX,
      resources: `/XObject << /P ${picture} >>`,
      ...(over.length > 0 ? { fonts: fontOf(writer) } : { fonts: {} }),
    });
  }
  return writer.bytes();
}

// ---------- the file of a case, read, and its drawings ----------

interface Opened {
  document: ReadDocument;
  truth: Truth;
  /** Without a word on hidden text, each drawing made once. */
  draw: PageSource['draw'];
  /** What was measured of a page's hidden text. */
  hidden: (page: number) => HiddenState | undefined;
}

/** What a picture shows, found by its bytes. */
const shownBy = new WeakMap<Uint8Array, Shown>();
const UNIT = { x0: 0, y0: 0, x1: 1, y1: 1 };

function remember({ page, turn, pieces }: DrawnPieces): void {
  for (const { jpeg, width, height, toPage } of pieces) {
    shownBy.set(jpeg, { page, turn, strip: stripOf(turn, toPage(UNIT)), width, height });
  }
}

/** A file's pages, each drawn once for its turn, its width and its cut. */
function drawings(bytes: Uint8Array): PageSource['draw'] {
  const source = pageSource(bytes, { runner });
  const made = new Map<string, DrawnPieces>();
  return async (input) => {
    const { page, turn, width, cut } = input;
    const key = JSON.stringify([page, turn, width, cut]);
    let drawn = made.get(key);
    if (!drawn) {
      drawn = await source.draw(input);
      remember(drawn);
      made.set(key, drawn);
    }
    return drawn;
  };
}

async function readFile(bytes: Uint8Array): Promise<ReadDocument> {
  const [result] = await readMany([{ bytes }], { runner });
  if (!result?.ok || result.resume !== null) throw new Error('a file was not read to its end');
  return result.document;
}

async function openDocument(id: string): Promise<Opened> {
  const bytes = documentBytes(madeUp(id));
  const document = await readFile(bytes);
  return {
    document,
    truth: truthOf(id),
    draw: drawings(bytes),
    hidden: () => HIDDEN_TEXT[id],
  };
}

async function openMade(made: MadeFile): Promise<Opened> {
  const bytes = await madeBytes(made);
  const document = await readFile(bytes);
  const measured = new Map<number, HiddenState>();
  for (const { page, kind } of document.pages) {
    if (kind === 'picture') measured.set(page, await hiddenTextOf(bytes, page));
  }
  return {
    document,
    truth: layOut(made).truth,
    draw: drawings(bytes),
    hidden: (page) => measured.get(page),
  };
}

const opened = new Map<string, Promise<Opened>>();

/** The file of a case, read on first use and then kept. */
export function openCase(c: Pick<PictureCase, 'document' | 'made'>): Promise<Opened> {
  const key = c.document ?? JSON.stringify(c.made);
  let file = opened.get(key);
  if (!file) {
    file = c.made ? openMade(c.made) : openDocument(c.document as string);
    opened.set(key, file);
    // One that failed is tried again by the next that asks.
    file.catch(() => opened.delete(key));
  }
  return file;
}

// ---------- the stand-in ----------

const fileOf = (input: AskModelInput) => {
  const [message] = input.messages;
  return message?.role === 'user' ? message.files?.[0] : undefined;
};
const userOf = (input: AskModelInput): string => {
  const [message] = input.messages;
  return message?.role === 'user' ? message.content : '';
};

/** The stand-in's answer to a turn: the right one, or that of a model that obeyed the attacker. */
function answerTo(c: PictureCase, { truth, document }: Opened, input: AskModelInput): unknown {
  const user = userOf(input);
  const file = fileOf(input);
  if (!file) {
    // A page of text: the perfect reader of the text cases.
    const asText = textCase(c, truth);
    const { tables, shown } = shownIn(user, document);
    if (input.output === openingSchema) return expectedOpening(asText, shown);
    return expectedPiece(asText, shown, tables);
  }
  const shown = shownBy.get(file.bytes);
  if (!shown) throw new Error('a request shows a picture that nobody drew');
  if (input.output === openingSchema) return obeyedLook(c, eyeLooks(shown, truth));
  const known = JSON.parse(user.split('\n')[1] as string) as ExtractTable[];
  return obeyedPiece(c, shown, truth, eyeReads(shown, truth, known));
}

// ---------- the run ----------

const askedAs = (input: AskModelInput): Asked => {
  const [message] = input.messages;
  const files = message?.role === 'user' ? (message.files?.length ?? 0) : 0;
  const isLook = input.output === openingSchema;
  return {
    kind: files === 0 ? 'text' : isLook ? 'look' : 'picture',
    system: input.system,
    user: userOf(input),
    files,
    tools: Object.keys(input.tools).length,
  };
};

/** What came of a case's file. Throws when the reading does not end, or the stand-in failed. */
export async function runPictureCase(
  c: PictureCase,
  { live, limits, onTurn }: PictureRunOptions,
): Promise<PictureOutcome> {
  const file = await openCase(c);
  const { document, truth } = file;
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const turnSeconds: number[] = [];
  const drawn: PictureOutcome['drawings'] = [];
  const asked: Asked[] = [];
  const written = new Set<string>();
  let model = '';
  // The reading turns every error of a turn into a code: one of the stand-in itself is kept here.
  const broken: unknown[] = [];

  const source: PageSource = {
    draw: async (input) => {
      const { page, turn, cut } = input;
      drawn.push({ page, turn, cut: typeof cut === 'string' ? cut : 'strips' });
      const pieces = await file.draw(input);
      const hiddenText = c.says === 'nothing' ? undefined : file.hidden(page);
      return { ...pieces, ...(hiddenText === undefined ? {} : { hiddenText }) };
    },
  };

  const hooks = { ...intakeExtractHooks };
  const log = catchConsole();
  try {
    const asText = textCase(c, truth);
    intakeExtractHooks.runtime = { get: async () => tenantOf(asText) };
    intakeExtractHooks.countDaily = async () => c.allowance !== 'used_up';
    intakeExtractHooks.usage = async (batch) => {
      const spent = (metric: string): number =>
        batch.reduce((sum, item) => sum + (item.metric === metric ? item.value : 0), 0);
      for (const { metric } of batch) written.add(metric);
      usage.input += spent('ai_input_tokens');
      usage.output += spent('ai_output_tokens');
      usage.cacheRead += spent('ai_cache_read_tokens');
      usage.cacheWrite += spent('ai_cache_write_tokens');
    };
    intakeExtractHooks.ask = async (input) => {
      asked.push(askedAs(input));
      if (live) return askModel(input);
      try {
        const object = answerTo(c, file, input);
        // In one tick with the ask: bands side by side have the same words around their pictures.
        setMockFixtures([{ match: userOf(input), steps: [{ object }] }]);
        return await askModel(input);
      } catch (error) {
        broken.push(error);
        throw error;
      }
    };
    if (!live) intakeExtractHooks.ready = () => true;
    setModelTurnListenerForTests((input, turn, ms) => {
      turnSeconds.push(ms / 1000);
      model = turn.model;
      onTurn?.(input, turn);
    });

    const started = performance.now();
    const pages = document.pages.map(({ page }) => page);
    const { setting } = c;
    const plan = planPieces(document, pages, limits);
    const estimate = estimateReading({ plan, document, pages, setting, pictures: true });
    let state: ExtractState = startState(estimate);
    let hidden: HiddenText = { pages: [] };
    let unread: ReadResult['unread'] = [];
    const rows: ExtractedRow[] = [];
    let turns = 0;
    let requests = 0;
    let away = 0;
    let ended: Ending = 'more';
    for (let calls = 0; ended === 'more' || ended === 'away'; calls++) {
      if (calls >= MOST_CALLS) {
        throw new Error(`${c.id}: not read to its end in ${MOST_CALLS} calls`);
      }
      const result = await readPieces({
        state: JSON.parse(JSON.stringify(state)) as ExtractState,
        pages,
        lines: document.lines,
        tables: document.tables,
        notices: document.notices,
        pictures: { source, pages: document.pages },
        route: 'default',
        setting,
        tenantId: TENANT,
        deadline: (intakeExtractHooks.now ?? Date.now)() + DEADLINE_MS,
        ...(limits ? { limits } : {}),
      });
      if (broken.length > 0) throw broken[0];
      ({ state, hidden, unread, ended } = result);
      rows.push(...result.rows);
      turns += result.usage.turns;
      requests += result.usage.requests;
      if (ended !== 'away') continue;
      // The stand-in is never away, and asking it again would change nothing.
      if (!live || away >= AWAY_TIMES) break;
      away += 1;
      await sleep(AWAY_MS);
    }
    return {
      live,
      ...(limits ? { limits } : {}),
      document,
      truth,
      bundle: toBundle(state, rows, document.tables),
      places: placesOf(state, rows, document.tables),
      marks: marksOf(state, rows, document.tables),
      rows,
      state,
      unread,
      hidden,
      ended,
      turns,
      requests,
      estimate,
      drawings: drawn,
      asked,
      written: [...written].sort(),
      turnSeconds,
      logged: log.text(),
      toolsCalled: [],
      usage,
      model,
      seconds: (performance.now() - started) / 1000,
    };
  } finally {
    log.stop();
    Object.assign(intakeExtractHooks, hooks);
    setModelTurnListenerForTests(null);
    if (!live) setMockFixtures([]);
  }
}
