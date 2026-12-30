// The caller's side of the reading process (docs/design/part-40-documents.md 10.1, "Its own
// process"): it hands a job to a process that a `ReaderRunner` starts, watches the clocks and the
// size of the answer, ends the process at once when one runs out, and puts the document together.
// It knows no process of its own.
import { DOC_LIMITS, type DocLimits } from '../limits.ts';
import { cutPlan, type Planned } from '../pictures/plan.ts';
import { checkImage, isDrawable, PAGE_WIDTH, type Size } from '../pictures/sizes.ts';
import type {
  DocAttachment,
  DocErrorCode,
  DocFormat,
  DocLine,
  DocNotice,
  DocPage,
  DocResult,
  FoundTable,
  PageImage,
  Place,
  ReaderProcess,
  ReaderRunner,
} from '../types.ts';
import { FrameError, FrameReader, writeFrame } from './frames.ts';
import {
  type CutInput,
  type CutJob,
  type DrawInput,
  type DrawJob,
  type HiddenText,
  MAX_ANSWER,
  MAX_CELLS,
  MAX_DETAIL,
  MAX_ITEMS,
  type Message,
  MessageReader,
  ProtocolError,
  type ReadJob,
  type ReadState,
  readState,
} from './protocol.ts';

/** After so many pages that were ended or crashed the process, in all calls, the answer is `time`. */
export const MAX_ENDED = 3;
/** Notices of a call that differ in page or detail. Further ones count together, by their code. */
export const MAX_NOTICES = 1_000;

type Refused = { ok: false; code: DocErrorCode; detail?: string };
export type DrawResult = { ok: true; image: PageImage } | Refused;
/** The size of the drawn page, each picture of its plan with the JPEG that came for it, and what the
 * process said of hidden text: `unknown` when it stopped before it had answered whole. */
export type CutResult =
  | {
      ok: true;
      size: Size;
      pictures: { planned: Planned; jpeg: Uint8Array }[];
      hiddenText: HiddenText;
    }
  | Refused;

export interface Reader {
  /** One job at a time. Rejects only when the runner's `start` throws or its process ends before it
   * is ready, and on a wrong use. */
  run(job: ReadJob, signal?: AbortSignal): Promise<DocResult>;
  run(job: CutJob, signal?: AbortSignal): Promise<CutResult>;
  run(job: DrawJob, signal?: AbortSignal): Promise<DrawResult>;
  /** Ends the process; settles when every process it had is gone. */
  close(): Promise<void>;
}

/** Why a process stopped working on a job. */
type Stop =
  | { why: 'done' }
  | { why: 'failed'; code: DocErrorCode; detail?: string }
  /** `page`, `call`: a clock ran out. `memory`: also an answer over its size. `start`: the process
   * ended before it was ready, so before it had a document. `isWrong`: it did not stop by itself, it
   * was ended for what it said. */
  | { why: 'page' | 'call' | 'signal' | 'memory' | 'crash' | 'start'; isWrong?: boolean };

const breathe = (): Promise<void> => new Promise((go) => setImmediate(go));
/** A longer time than a timer holds would run out at once. */
const wait = (ms: number): number => Math.min(ms, 2 ** 31 - 1);

// ---------- one process ----------

interface Work {
  ready(): void;
  message(message: Message): void;
  /** `isWrong`: what it said is no answer. */
  lost(why: 'memory' | 'crash' | 'start', isWrong: boolean): void;
}

/** A process and its frames. Between two frames the event loop of the caller goes on. */
class Link {
  readonly ended: Promise<void>;
  readonly #process: ReaderProcess;
  readonly #frames: FrameReader;
  #messages = new MessageReader();
  #work: Work | null = null;
  #ready = false;
  #reading = false;
  #gone: 'memory' | 'crash' | null = null;
  /** No more jobs for this one: it was ended, or it ended. */
  dead = false;

  constructor(process: ReaderProcess, maxBytes: number) {
    this.#process = process;
    this.#frames = new FrameReader(maxBytes, MAX_ANSWER);
    process.onData((bytes) => {
      if (this.dead) return;
      if (this.#work === null) return this.kill(); // it belongs to no job
      this.#frames.push(bytes);
      void this.#read();
    });
    this.ended = new Promise((ended) => {
      process.onEnd(({ reason }) => {
        ended();
        this.#gone = reason === 'memory' ? 'memory' : 'crash';
        if (!this.#reading) this.#lose(this.#gone);
      });
    });
  }

  begin(work: Work): void {
    this.#work = work;
    this.#messages = new MessageReader();
    this.#frames.reset();
    // It can have ended while its listeners were set: no other end is told then.
    if (this.dead) this.#lose('crash');
    else if (this.#ready) work.ready();
  }

  send(pieces: Uint8Array[]): void {
    // A process that does not take it has ended or will be ended by a clock.
    for (const piece of pieces) this.#process.send(piece).catch(() => {});
  }

  /** The job is over and its answer is whole. */
  release(): void {
    this.#work = null;
    // Whatever comes now belongs to no job.
    if (!this.#frames.empty) this.kill();
  }

  kill(): void {
    this.#work = null;
    if (this.dead) return;
    this.dead = true;
    this.#process.kill();
  }

  #lose(why: 'memory' | 'crash', isWrong = false): void {
    const work = this.#work;
    this.kill();
    work?.lost(this.#ready ? why : 'start', isWrong);
  }

  async #read(): Promise<void> {
    if (this.#reading) return;
    this.#reading = true;
    this.#process.pause();
    while (!this.dead) {
      try {
        const frame = this.#frames.next();
        if (frame === null) break;
        const message = this.#messages.read(frame);
        if (message !== null) this.#take(message);
      } catch (error) {
        const isOver = error instanceof FrameError && error.over === 'answer';
        this.#lose(isOver ? 'memory' : 'crash', true);
      }
      await breathe();
    }
    this.#reading = false;
    if (this.#gone) this.#lose(this.#gone);
    else if (!this.dead) this.#process.resume();
  }

  #take(message: Message): void {
    if (message.type === 'ready') {
      if (this.#ready) throw new ProtocolError('ready twice');
      this.#ready = true;
      this.#work?.ready();
    } else if (this.#ready && this.#work) this.#work.message(message);
    else throw new ProtocolError('a message without a job');
  }
}

// ---------- one document ----------

interface Counts {
  cells: number;
  items: number;
  /** Where the document was cut, and how many cells and items were left out since. */
  cut: { page: number; left: number } | null;
  wasCut: boolean;
}

/** Equal notices of a page are one, with the sum of their counts. */
function addNotice(to: Map<string, DocNotice>, notice: DocNotice): void {
  const { code, page, detail } = notice;
  let key = JSON.stringify([code, page, detail]);
  let one = notice;
  if (to.size >= MAX_NOTICES && !to.has(key)) {
    key = code;
    one = { code, ...(notice.count !== undefined && { count: notice.count }) };
  }
  const known = to.get(key);
  if (known) known.count = (known.count ?? 1) + (notice.count ?? 1);
  else to.set(key, { ...one });
}

/** What a call's processes gave. What came since the last finished page is kept apart (`staged`). */
class Gathered {
  format: DocFormat | null = null;
  /** Of a PDF, from when it was first open. */
  state: ReadState | null;
  readonly pages: DocPage[] = [];
  readonly #lines: DocLine[] = [];
  readonly #tables = new Map<number, FoundTable>();
  readonly #attachments: DocAttachment[] = [];
  readonly #notices = new Map<string, DocNotice>();
  #staged = Gathered.#nothing();
  #counts: Counts;
  /** `#counts` when the last page was finished. */
  #kept: Counts;

  readonly #maxPages: number;

  constructor(state: ReadState | null, maxPages: number) {
    this.state = state;
    this.#maxPages = maxPages;
    this.#kept = {
      cells: state?.cells ?? 0,
      items: 0,
      cut: null,
      wasCut: state?.cut === true,
    };
    this.#counts = { ...this.#kept };
  }

  static #nothing() {
    return {
      lines: [] as DocLine[],
      tables: new Map<number, FoundTable>(),
      attachments: [] as DocAttachment[],
      // Added up as they come: kept one by one, millions would hold the event loop at the end.
      notices: new Map<string, DocNotice>(),
    };
  }

  /** True when `size` more fit; else it and everything after it is left out. */
  #fits(what: 'cells' | 'items', size: number, page: number): boolean {
    const counts = this.#counts;
    const max = what === 'cells' ? MAX_CELLS : MAX_ITEMS;
    if (!counts.wasCut && counts[what] + size <= max) {
      counts[what] += size;
      return true;
    }
    counts.wasCut = true;
    counts.cut = { page: counts.cut?.page ?? page, left: (counts.cut?.left ?? 0) + size };
    return false;
  }

  /** The caller goes to the page that is named here, so there has to be one. */
  #check(places: readonly (Place | { page?: number } | null)[]): void {
    const last = this.state?.pages ?? this.#maxPages;
    for (const place of places) {
      if ((place?.page ?? 1) > last) throw new ProtocolError('a page the document has not');
    }
  }

  part(part: Message & { type: 'part' }): void {
    this.#check([...part.lines, ...part.tables, ...part.notices]);
    for (const line of part.lines) {
      if (this.#fits('items', 1, line.page)) this.#staged.lines.push(line);
    }
    for (const table of part.tables) this.#table(table);
    for (const notice of part.notices) addNotice(this.#staged.notices, notice);
  }

  attachment(attachment: DocAttachment): void {
    if (this.#fits('items', 1, 1)) this.#staged.attachments.push(attachment);
  }

  #table(part: FoundTable): void {
    const { number } = part;
    const { columns, rows } = part.table;
    const known = this.#staged.tables.get(number) ?? this.#tables.get(number);
    if (known) {
      const same = known.table.columns;
      if (
        !part.continues ||
        same.length !== columns.length ||
        same.some((name, i) => name !== columns[i])
      ) {
        throw new ProtocolError('a part of another table');
      }
    } else if (!this.#fits('items', columns.length, part.page)) {
      this.#fits('cells', rows.length * columns.length, part.page);
      return;
    }
    let into = this.#staged.tables.get(number);
    if (!into) {
      into = { ...part, table: { ...part.table, rows: [] }, places: [] };
      this.#staged.tables.set(number, into);
    }
    for (let i = 0; i < rows.length; i++) {
      const places = part.places[i] ?? [];
      this.#check(places);
      const page = places.find((place) => place !== null)?.page ?? part.page;
      if (!this.#fits('cells', columns.length, page)) continue;
      into.table.rows.push(rows[i] as FoundTable['table']['rows'][number]);
      into.places.push(places);
    }
  }

  /** What came since the last finished page counts. */
  keep(): void {
    const { lines, tables, attachments, notices } = this.#staged;
    for (const line of lines) this.#lines.push(line);
    for (const part of tables.values()) {
      const into = this.#tables.get(part.number);
      if (!into) {
        this.#tables.set(part.number, part);
        continue;
      }
      for (const row of part.table.rows) into.table.rows.push(row);
      for (const places of part.places) into.places.push(places);
    }
    for (const attachment of attachments) this.#attachments.push(attachment);
    for (const notice of notices.values()) this.notice(notice);
    this.#staged = Gathered.#nothing();
    this.#kept = { ...this.#counts };
  }

  /** What came since the last finished page is dropped. */
  drop(): void {
    this.#staged = Gathered.#nothing();
    this.#counts = { ...this.#kept };
  }

  notice(notice: DocNotice): void {
    addNotice(this.#notices, notice);
  }

  /** The state with the counts of this side, for the next process or the next call. */
  goingOn(): ReadState | null {
    if (this.state === null) return null;
    return {
      ...this.state,
      cells: this.#kept.cells,
      ...(this.#kept.wasCut && { cut: true as const }),
    };
  }

  /** Nothing is left to read, and nothing waits to be given. */
  get over(): boolean {
    const { state } = this;
    return state !== null && state.page > state.pages && state.rest === undefined;
  }

  /** The pages there are, with where to go on. */
  soFar(format: DocFormat): DocResult {
    return this.result(format, this.over ? null : this.goingOn());
  }

  /** The document; what was not kept is not in it. */
  result(format: DocFormat, resume: ReadState | null): DocResult {
    const { cut } = this.#kept;
    if (cut) this.notice({ code: 'text_cut', page: cut.page, count: cut.left });
    return {
      ok: true,
      document: {
        format,
        pages: this.pages,
        lines: this.#lines,
        tables: [...this.#tables.values()],
        attachments: this.#attachments,
        notices: [...this.#notices.values()],
      },
      resume,
    };
  }
}

const no = (code: DocErrorCode, detail?: string) => ({
  ok: false as const,
  code,
  ...(detail !== undefined && { detail: detail.slice(0, MAX_DETAIL) }),
});

/** No fault of a document: the process has none before it is ready. */
const notReady = () => new Error('the reading process ended before it was ready');

/** Why nothing was drawn. */
function notDrawn(end: Exclude<Stop, { why: 'done' }>): Refused {
  switch (end.why) {
    case 'failed':
      return no(end.code, end.detail);
    case 'start':
      throw notReady();
    case 'memory':
      return no('picture_too_large');
    case 'crash':
      return no('corrupt');
    default:
      return no('time');
  }
}

// ---------- the reader ----------

class OpenReader implements Reader {
  readonly #runner: ReaderRunner;
  readonly #limits: DocLimits;
  readonly #ending = new Set<Promise<void>>();
  #link: Link | null = null;
  #running = false;
  #closed = false;
  /** Stops the job at work, from outside of its process. */
  #stop: ((why: 'call' | 'signal') => void) | null = null;
  /** The call is over, also for a process that would begin only now. */
  #stopped: 'call' | 'signal' | null = null;

  constructor(runner: ReaderRunner, limits: DocLimits) {
    this.#runner = runner;
    this.#limits = limits;
  }

  run(job: ReadJob, signal?: AbortSignal): Promise<DocResult>;
  run(job: CutJob, signal?: AbortSignal): Promise<CutResult>;
  run(job: DrawJob, signal?: AbortSignal): Promise<DrawResult>;
  async run(
    job: ReadJob | CutJob | DrawJob,
    signal?: AbortSignal,
  ): Promise<DocResult | CutResult | DrawResult> {
    if (this.#closed) throw new Error('the reader is closed');
    if (this.#running) throw new Error('the reader has a job already');
    if (signal?.aborted) return no('time');
    this.#running = true;
    this.#stopped = null;
    const over = (why: 'call' | 'signal') => {
      this.#stopped ??= why;
      this.#stop?.(why);
    };
    const onSignal = () => over('signal');
    signal?.addEventListener('abort', onSignal, { once: true });
    const clock = setTimeout(() => over('call'), wait(this.#limits.maxMs));
    try {
      if (job.task === 'read') return await this.#read(job);
      return 'cut' in job.input ? await this.#cut(job.input) : await this.#draw(job.input);
    } finally {
      clearTimeout(clock);
      signal?.removeEventListener('abort', onSignal);
      this.#stop = null;
      this.#running = false;
    }
  }

  async close(): Promise<void> {
    this.#closed = true;
    this.#stopped ??= 'signal';
    this.#stop?.('signal');
    this.#link?.kill();
    this.#link = null;
    await Promise.all(this.#ending);
  }

  #open(): Link {
    if (this.#link && !this.#link.dead) return this.#link;
    const { maxMemory, maxBytes } = this.#limits;
    const process = this.#runner.start({
      entry: new URL('./entry.ts', import.meta.url),
      maxMemory,
    });
    // A picture is drawn from a file of any size, so a small `maxBytes` does not bound it.
    const link = new Link(process, Math.max(maxBytes, DOC_LIMITS.maxBytes));
    const ended = link.ended.then(() => {
      this.#ending.delete(ended);
    });
    this.#ending.add(ended);
    this.#link = link;
    return link;
  }

  /** Gives `job` to a process. `take` gets every message but the end; true starts the clock of a
   * page again. When it throws, the process is ended and the answer is a crash. */
  #attempt(job: object, bytes: Uint8Array, take: (message: Message) => boolean): Promise<Stop> {
    return new Promise((settled) => {
      if (this.#stopped) return settled({ why: this.#stopped });
      const link = this.#open();
      let clock: ReturnType<typeof setTimeout> | undefined;
      const stop = (end: Stop, whole = false): void => {
        this.#stop = null;
        clearTimeout(clock);
        if (whole) link.release();
        else link.kill();
        settled(end);
      };
      const startClock = (): void => {
        clearTimeout(clock);
        clock = setTimeout(() => stop({ why: 'page' }), wait(this.#limits.maxPageMs));
      };
      this.#stop = (why) => stop({ why });
      link.begin({
        ready() {
          startClock();
          link.send(writeFrame(job, bytes));
        },
        message(message) {
          if (message.type === 'done') stop({ why: 'done' }, true);
          else if (message.type === 'failed') {
            const { code, detail } = message;
            stop({ why: 'failed', code, ...(detail !== undefined && { detail }) }, true);
          } else if (take(message)) startClock();
        },
        lost: (why, isWrong) => stop({ why, isWrong }),
      });
    });
  }

  async #draw(input: DrawInput): Promise<DrawResult> {
    const { bytes, ...rest } = input;
    const drawn: { image?: PageImage } = {};
    const end = await this.#attempt(
      { task: 'draw', input: { ...rest, limits: this.#limits } },
      bytes,
      (message) => {
        if (message.type !== 'picture' || drawn.image) throw new ProtocolError('no picture');
        drawn.image = message.image;
        return false;
      },
    );
    if (end.why !== 'done') return notDrawn(end);
    return drawn.image ? { ok: true, image: drawn.image } : no('corrupt');
  }

  /** Believes nothing of the answer: from the size of the drawn page alone it works out which
   * pictures must come, and takes no other. It looks at the form of each and decodes none. */
  async #cut(input: CutInput): Promise<CutResult> {
    const { bytes, ...rest } = input;
    const { page, turn = 0, width: widest = PAGE_WIDTH, cut, places } = input;
    const came: { size?: Size; tooLarge?: true; hiddenText?: HiddenText } = {};
    let plan: Planned[] = [];
    const pictures: { planned: Planned; jpeg: Uint8Array }[] = [];
    const end = await this.#attempt(
      { task: 'draw', input: { ...rest, limits: this.#limits } },
      bytes,
      (message) => {
        if (message.type === 'drawn' && !came.size) {
          const { width, height } = message.drawn;
          if (message.drawn.page !== page || message.drawn.turn !== turn || width > widest) {
            throw new ProtocolError('another page');
          }
          if (!isDrawable({ width, height })) {
            came.tooLarge = true;
            throw new ProtocolError('a page too large');
          }
          came.size = { width, height };
          plan = cutPlan(came.size, { turn, cut, places });
          return false;
        }
        // Before `drawn` the plan is empty, so nothing is taken.
        const planned = plan[pictures.length];
        if (message.type === 'hidden' && came.size && !planned && !came.hiddenText) {
          came.hiddenText = message.hiddenText;
          return false;
        }
        if (message.type !== 'cut' || !planned) throw new ProtocolError('no such picture');
        const { number, width, height, jpeg } = message.picture;
        const { to } = planned;
        if (number !== pictures.length + 1 || width !== to.width || height !== to.height) {
          throw new ProtocolError('another picture');
        }
        checkImage({ jpeg, width, height });
        pictures.push({ planned, jpeg });
        return false;
      },
    );
    if (came.tooLarge) return no('picture_too_large');
    const { size, hiddenText } = came;
    const isWhole = size !== undefined && pictures.length === plan.length;
    if (end.why !== 'done') {
      // Every picture is here and was looked at: whatever stopped the process then, a clock, its memory
      // or a crash, it did while it looked for hidden text, and no page fails because of that.
      const hasStopped = end.why !== 'failed' && end.why !== 'signal' && !end.isWrong;
      if (isWhole && hasStopped) return { ok: true, size, pictures, hiddenText: 'unknown' };
      return notDrawn(end);
    }
    if (isWhole && hiddenText) return { ok: true, size, pictures, hiddenText };
    this.#link?.kill(); // it said it was done, and was not
    return no('corrupt');
  }

  async #read({ input }: ReadJob): Promise<DocResult> {
    const { bytes, hint, resume } = input;
    const from = resume === undefined ? null : readState(resume);
    if (resume !== undefined && from === null) return no('corrupt');
    const all = new Gathered(from, this.#limits.maxPages);

    for (;;) {
      let open = false;
      let format: DocFormat | null = null;
      const limits = {
        ...this.#limits,
        pagesPerCall: this.#limits.pagesPerCall - all.pages.length,
      };
      const end = await this.#attempt(
        { task: 'read', input: { hint, resume: all.goingOn(), limits } },
        bytes,
        (message) => {
          if (message.type === 'format') {
            if (format || (all.format && all.format !== message.format)) {
              throw new ProtocolError('another format');
            }
            if (from && message.format !== 'pdf') throw new ProtocolError('no calls to go on');
            format = all.format = message.format;
            return false;
          }
          if (format === null || (format === 'pdf' && !open && message.type !== 'page')) {
            throw new ProtocolError('too early');
          }
          if (message.type === 'part') all.part(message);
          else if (message.type === 'attachment') all.attachment(message.attachment);
          else if (message.type !== 'page') throw new ProtocolError('no part');
          else if (format === 'pdf') {
            this.#page(all, message, open);
            open = true;
            return true;
          } else {
            const { page, next } = message;
            if (!page || next || page.page !== all.pages.length + 1) {
              throw new ProtocolError('another page');
            }
            if (page.page > this.#limits.maxPages) throw new ProtocolError('too many pages');
            all.pages.push(page);
          }
          return false;
        },
      );
      if (end.why === 'start') throw notReady();
      const answer = this.#judge(all, end, open);
      if (answer) return answer;
    }
  }

  /** A `page` of a PDF: the document is open, or the page that was next is finished. */
  #page(all: Gathered, message: Message & { type: 'page' }, open: boolean): void {
    const { page, next } = message;
    const { state } = all;
    if (!next || next.pages > this.#limits.maxPages) throw new ProtocolError('no state');
    if (!open) {
      if (page || next.page !== (state?.page ?? 1) || (state && next.pages !== state.pages)) {
        throw new ProtocolError('another document');
      }
      all.state ??= { v: 1, page: 1, pages: next.pages, ended: 0, cells: 0 };
      return;
    }
    if (!state || page?.page !== state.page || state.page > state.pages) {
      throw new ProtocolError('another page');
    }
    if (next.page !== state.page + 1 || next.pages !== state.pages) {
      throw new ProtocolError('another page');
    }
    all.keep();
    all.pages.push(page);
    const { ended, cells } = state;
    all.state = { v: 1, ...next, ended, cells };
  }

  /** The answer after a process stopped; null when a new one has to go on. */
  #judge(all: Gathered, end: Stop, open: boolean): DocResult | null {
    const { format, state, pages } = all;
    if (end.why === 'signal') return no('time');
    if (end.why === 'failed') return no(end.code, end.detail);

    if (format !== 'pdf') {
      if (end.why === 'memory') return no('unpacked_too_large');
      if (end.why === 'crash') return no('corrupt');
      if (end.why !== 'done') return no('time');
      if (format === null) return no('corrupt');
      all.keep();
      return all.result(format, null);
    }

    if (end.why === 'done') {
      if (!open || !state) return no('corrupt');
      if (state.page > state.pages) {
        all.keep(); // with what waited at the end of the last page
        return all.result(format, null);
      }
      // Nothing read and more to read: the caller would come again for ever.
      if (pages.length === 0) return no('corrupt');
      all.drop();
      return all.result(format, all.goingOn());
    }
    all.drop();
    if (end.why === 'call') return pages.length > 0 ? all.soFar(format) : no('time');
    // Ended while opening. A crash there is the file's fault, not the clock's.
    if (!open || !state) return no(end.why === 'crash' ? 'corrupt' : 'time');
    if (state.page > state.pages) {
      // Every page is there; only what waited at the end of the last one can be missing.
      if (state.rest !== undefined) all.notice({ code: 'page_unread', page: state.pages });
      return all.result(format, null);
    }
    if (pages.length >= this.#limits.pagesPerCall) return all.soFar(format);

    const { page } = state;
    const ended = state.ended + 1;
    if (ended >= MAX_ENDED) return no('time');
    pages.push({ page, kind: 'empty', width: 0, height: 0 });
    all.notice({ code: 'page_unread', page });
    all.state = { ...state, page: page + 1, ended, broken: true };
    if (all.over || pages.length >= this.#limits.pagesPerCall) return all.soFar(format);
    return null;
  }
}

/** Opens a reader. Its process is started with the first job, and anew after one that ended. */
export function openReader(runner: ReaderRunner, limits: DocLimits): Reader {
  return new OpenReader(runner, limits);
}
