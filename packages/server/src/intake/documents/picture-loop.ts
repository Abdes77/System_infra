// The picture pages of a document in one run of its reading (TIMPU3S04, Q40.451, Q40.452 and
// Q40.454): which pages are left, when one is looked at, drawn, cut into pieces, held back or given
// up. What a turn costs and when it is asked is decided in extract.ts, for text and pictures alike.
//
// Hidden text. Whether a drawing shows text that a person may not see is known only once it is
// there, so it is looked at on every drawing, in the one place where a picture comes in (`drawn`),
// before the picture can reach a turn (`heldBack` of visible.ts). A page held back is done with:
// its pieces and the pictures of it at hand are dropped, it is not drawn again in this reading, and
// the state keeps why, so that the person is told in every run.
//
// The bytes of a picture at hand are the source's own. A turn goes only when they are still those that
// were judged (`isAsDrawn`): a source that writes the next page over them would put a page that is
// held back, or another one, into the turn of a page that may be sent.
//
// A picture lives in this object only, so for one run: not in the state, a result or a log. The words
// of an error of the source are dropped where it arrives.
import { createHash } from 'node:crypto';
import type { Band, DocPage, Turn } from '@erp/intake-docs';
import { drawnWidth, isTall, pictureChoice } from './picture-pages.ts';
import {
  bandPiece,
  bandStrips,
  type Cut,
  checkDrawn,
  type DrawInput,
  type DrawnPieces,
  halveBand,
  NoPictureError,
  type PageSource,
  type Strip,
  wholePiece,
} from './pictures.ts';
import {
  type BandPiece,
  type ExtractState,
  type Layout,
  LIMITS,
  type Limits,
  type LinePiece,
  type Notices,
  type PicturePage,
  type PicturePiece,
  type Piece,
  type SendSetting,
} from './types.ts';
import { heldBack } from './visible.ts';

/** A piece still to ask, and how often it failed at its smallest. */
export interface LineEntry {
  piece: LinePiece;
  tries: number;
}
export interface PictureEntry {
  piece: PicturePiece;
  tries: number;
}
export type Entry = LineEntry | PictureEntry;
/** A picture of this run; `height`: of the whole page as it was drawn. */
export interface AtHand {
  picture: Band;
  height: number;
  /** Of its bytes as they were judged. */
  digest: string;
}
/** Something of a page to ask. Without `hand` its picture has to be drawn first, and without
 * `entry` the pieces of the page are made then. */
export interface PictureItem {
  page: number;
  entry: PictureEntry | null;
  hand: AtHand | null;
}

/** What the pages need of the run they are part of. */
interface PictureRun {
  state: ExtractState;
  limits: Limits;
  signal: AbortSignal | undefined;
  timeLeft: () => number;
  notice: (notices: Notices) => void;
  /** Into `unread`, never to be asked again. */
  setAside: (pieces: readonly Piece[]) => void;
}

export interface Pictures {
  source: PageSource;
  pages: readonly DocPage[];
}

const isPicture = (piece: Piece): piece is PicturePiece => piece.kind !== 'lines';
/** Where a piece begins, from the top of its page. */
const topOf = (piece: PicturePiece): number => (piece.kind === 'band' ? piece.y0 : 0);

/** The strip of a piece in whole pixel rows: the same numbers as when it was first cut. */
function stripOfRows({ y0, y1 }: BandPiece, height: number): Strip {
  const [top, bottom] = [Math.round(y0 * height), Math.round(y1 * height)];
  return { from: top / height, share: (bottom - top) / height };
}

const digestOf = ({ jpeg }: Band): string => createHash('sha256').update(jpeg).digest('base64');

/** The bottom pixel row that the id of a band names; 0 for any other id. */
const bottomOf = (id: string): number => Number(/^b\d+-\d+-\d+-(\d+)$/.exec(id)?.[1] ?? 0);

/** Each field read once, so that what is checked, judged and sent is the same. */
function readOnce(piece: Band): Band {
  const { id, page, turn, jpeg, width, height } = piece;
  return { id, page, turn, jpeg, width, height, toPage: (box) => piece.toPage(box) };
}

type Answer = { how: 'drawn'; drawn: DrawnPieces } | { how: 'again' | 'never' };

export class PicturePages {
  /** The pages that may be asked, ascending. */
  private readonly ask: readonly number[];
  private readonly docPages: ReadonlyMap<number, DocPage>;
  /** No asked page is one of text. */
  private readonly onlyPictures: boolean;
  /** By the id of the piece they show. */
  private readonly hand = new Map<string, AtHand>();
  /** Pages of which a drawing failed: they are drawn again in the next run. */
  private readonly resting = new Set<number>();
  /** By page the good drawings since its last turn. */
  private readonly unsent = new Map<number, number>();
  /** Planned pages whose height the state lost: what is open of them is known once they are drawn. */
  private readonly unmeasured = new Set<number>();
  private hasDrawn = false;
  /** The source has not answered yet, though nobody waits any more: never two drawings at once. */
  private busy = false;

  constructor(
    private readonly run: PictureRun,
    private readonly input: {
      pages: readonly number[];
      setting: SendSetting;
      pictures?: Pictures | undefined;
    },
  ) {
    const docPages = input.pictures?.pages ?? [];
    this.docPages = new Map(docPages.map((page) => [page.page, page]));
    this.onlyPictures = input.pages.every((page) => this.docPages.get(page)?.kind !== 'text');
    this.ask = this.choice().ask;
  }

  private choice() {
    const { pages, setting } = this.input;
    const docPages = [...this.docPages.values()];
    return pictureChoice({ pages, docPages, setting, limits: this.run.limits });
  }

  /** Whether a page may be asked at all, whatever became of it, or is not asked for a limit, which
   * has to be told. */
  get any(): boolean {
    return this.ask.length > 0 || this.choice().over.length > 0;
  }

  // ---------- the state ----------

  private known(page: number): PicturePage | undefined {
    return this.run.state.pictures?.[page];
  }

  private page(page: number): PicturePage {
    const { state } = this.run;
    state.pictures ??= {};
    const known = state.pictures[page] ?? { rows: 0, draws: 0, lookTries: 0 };
    state.pictures[page] = known;
    return known;
  }

  private turnOf(page: number): Turn {
    return this.run.state.turns[page] ?? 0;
  }

  /** Its size as drawn belongs to its turn. */
  private setTurn(page: number, turn: Turn): void {
    const known = this.page(page);
    if (turn !== this.turnOf(page)) {
      delete known.width;
      delete known.height;
    }
    this.run.state.turns[page] = turn;
  }

  private openOf(page: number): PictureEntry[] {
    return (this.run.state.openPictures ?? []).filter(({ piece }) => piece.page === page);
  }

  /** Leaves the open pieces that `stays` allows. A state without the list gets none. */
  private keepOpen(stays: (piece: PicturePiece) => boolean): void {
    const { state } = this.run;
    if (state.openPictures === undefined) return;
    state.openPictures = state.openPictures.filter(({ piece }) => stays(piece));
  }

  private dropOpen(page: number): void {
    this.keepOpen((piece) => piece.page !== page);
  }

  private open(entries: readonly PictureEntry[]): void {
    const { state } = this.run;
    state.openPictures = [...(state.openPictures ?? []), ...entries];
  }

  /** The piece is not open any more. */
  take({ id }: PicturePiece): void {
    this.keepOpen((piece) => piece.id !== id);
  }

  /** The pages held back so far, and why. */
  static heldIn(state: ExtractState): Map<number, 'some' | 'unknown'> {
    return new Map(
      Object.entries(state.pictures ?? {}).flatMap(([page, known]) =>
        // A state is data: a reason that is none is told as not known. `none` is no reason, too.
        known?.held === undefined
          ? []
          : [[Number(page), known.held === 'some' ? 'some' : 'unknown'] as const],
      ),
    );
  }

  /** The first page whose look found entries: how the later ones are taken to stand. */
  private assumed(): { layout: Layout; turn: Turn } | undefined {
    for (const [page, { looked, layout }] of Object.entries(this.run.state.pictures ?? {})) {
      if (looked && layout !== undefined && layout !== 'none') {
        return { layout, turn: this.turnOf(Number(page)) };
      }
    }
    return undefined;
  }

  private isFinished(page: number): boolean {
    const known = this.known(page);
    if (known === undefined) return false;
    if (known.out || known.held !== undefined || known.layout === 'none') return true;
    if (!known.planned || this.unmeasured.has(page) || this.openOf(page).length > 0) return false;
    if (known.looked || known.rows > 0) return true;
    // Without rows and with a piece that nobody could read there is nothing to learn from a look.
    return this.run.state.unread.some((piece) => piece.page === page && isPicture(piece));
  }

  /** The pages something is left of, ascending. */
  left(): number[] {
    return this.ask.filter((page) => !this.isFinished(page));
  }

  /** The ids of what is read or given up. */
  private settledIds(): Set<string> {
    const { done, unread } = this.run.state;
    return new Set([...done, ...unread.map(({ id }) => id)]);
  }

  /** How a page was cut at the turn it has, as the ids of its pieces show; undefined without one. */
  private cutBefore(page: number, ids: Iterable<string>): 'band' | 'whole' | undefined {
    const turn = this.turnOf(page);
    const wholeId = wholePiece(page, turn).id;
    let kind: 'whole' | undefined;
    for (const id of ids) {
      if (id.startsWith(`b${page}-${turn}-`)) return 'band';
      if (id === wholeId) kind = 'whole';
    }
    return kind;
  }

  /** How a page is cut that has no piece yet: by its own look, or by that of another page. */
  private kindOf(page: number): 'band' | 'whole' {
    const known = this.known(page);
    const layout = known?.looked ? known.layout : this.assumed()?.layout;
    const size = this.docPages.get(page);
    const isTooTall = size !== undefined && isTall(size, this.turnOf(page), this.run.limits);
    return layout === 'cards' && !isTooTall ? 'whole' : 'band';
  }

  /** All pieces of a page of this height, as they are first cut. */
  private piecesOf(page: number, kind: 'band' | 'whole', height: number): PicturePiece[] {
    const turn = this.turnOf(page);
    if (kind === 'whole') return [wholePiece(page, turn)];
    return bandStrips(height, this.run.limits).map((strip) => bandPiece(page, turn, strip, height));
  }

  /**
   * What a state cannot have from here is taken out of it, and the list of open pieces is made anew.
   * What must be open of a planned page follows from its height, its turn and what of it is read or
   * given up; of the list itself only the tries count. So a list that lost a piece, or holds one that
   * is none of its page, leaves out no part of a page, and no part is asked twice: such a piece would
   * be drawn without end, or its rows would stand beside those of the bands around it.
   */
  private repair(): void {
    const { state } = this.run;
    for (const [page, known] of Object.entries(state.pictures ?? {})) {
      if (typeof known !== 'object' || known === null) delete state.pictures?.[Number(page)];
      else {
        // Below 0 the tries would never be used up.
        for (const count of ['rows', 'draws', 'lookTries'] as const) {
          if (!(known[count] >= 0)) known[count] = 0;
        }
      }
    }
    const given: unknown = state.openPictures;
    const tries = new Map<string, number>();
    for (const entry of Array.isArray(given) ? given : []) {
      const id: unknown = entry?.piece?.id;
      if (typeof id !== 'string') continue;
      const isCount = entry.tries >= 0;
      tries.set(id, isCount ? entry.tries : 0);
    }
    this.unmeasured.clear();
    const settled = this.settledIds();
    const open = new Map<string, PictureEntry>();
    let isPlanned = false;
    for (const [key, known] of Object.entries(state.pictures ?? {})) {
      if (!known.planned) continue;
      isPlanned = true;
      if (known.out || known.held !== undefined || known.layout === 'none') continue;
      for (const entry of this.mustBeOpen(Number(key), settled, tries)) {
        open.set(entry.piece.id, entry);
      }
    }
    if (!isPlanned && !Array.isArray(given)) {
      delete state.openPictures;
      return;
    }
    // Those the list had keep their places in it.
    const had = [...tries.keys()].flatMap((id) => open.get(id) ?? []);
    state.openPictures = [
      ...had,
      ...[...open.values()].filter(({ piece }) => !tries.has(piece.id)),
    ];
  }

  /** What must be open of a planned page. A page without a height that fits is `unmeasured`, unless
   * all of it is settled: it has to be drawn, as it was cut before. */
  private mustBeOpen(
    page: number,
    settled: ReadonlySet<string>,
    tries: ReadonlyMap<string, number>,
  ): PictureEntry[] {
    const known = this.page(page);
    const turn = this.turnOf(page);
    const start = `b${page}-${turn}-`;
    const { id: wholeId } = wholePiece(page, turn);
    const kind =
      this.cutBefore(page, settled) ??
      (tries.has(wholeId) ? 'whole' : this.cutBefore(page, tries.keys())) ??
      this.kindOf(page);
    if (kind === 'whole') return this.unsettled(wholePiece(page, turn), settled, tries);
    const { drawnPixels, narrowestWidth } = this.run.limits;
    let lowest = 1;
    for (const id of [...settled, ...tries.keys()]) {
      if (id.startsWith(start)) lowest = Math.max(lowest, bottomOf(id));
    }
    const { height: was = 0 } = known;
    // No page is drawn higher: a number without end would be cut into bands without end.
    const isHeight =
      Number.isSafeInteger(was) && was >= lowest && was <= drawnPixels / narrowestWidth;
    if (!isHeight) {
      delete known.width;
      delete known.height;
      if (!this.docPages.has(page)) {
        this.unmeasured.add(page);
        return [];
      }
    }
    const height = this.heightAt(page, turn);
    const open = this.piecesOf(page, 'band', height).flatMap((piece) =>
      this.unsettled(piece, settled, tries, height),
    );
    if (isHeight || (open.length === 0 && lowest === height)) return open;
    this.unmeasured.add(page);
    return [];
  }

  /**
   * Before anything is drawn: what may not be asked any more is dropped, whatever the state holds,
   * and told once. Without a picture page in the document or the state nothing is changed.
   */
  settle(): void {
    const { state, limits } = this.run;
    this.repair();
    const { notSent, over } = this.choice();
    for (const page of notSent) this.setOut(page, 'pictures_not_sent');
    for (const page of over) this.setOut(page, 'pages_over_limit');
    for (const page of this.ask) {
      if (drawnWidth(this.docPages.get(page) as DocPage, 0, limits) === null) {
        this.setOut(page, 'pieces_unread');
      } else if (
        this.known(page) &&
        !((this.known(page) as PicturePage).draws < limits.drawTries)
      ) {
        if (!this.isFinished(page)) this.giveUp(page);
      }
    }
    // Begun, and no longer asked for.
    const asked = new Set(this.ask);
    for (const page of Object.keys(state.pictures ?? {}).map(Number)) {
      if (!asked.has(page)) this.setOut(page, 'pieces_unread');
    }
    this.keepOpen(
      ({ page }) => asked.has(page) && this.known(page)?.planned === true && !this.isFinished(page),
    );
  }

  /** A page that is never asked (any more): once, as a whole. */
  private setOut(page: number, code: keyof Notices): void {
    if (this.isFinished(page)) return;
    this.page(page).out = true;
    this.dropOpen(page);
    this.run.setAside([wholePiece(page, 0)]);
    this.run.notice({ [code]: 1 });
  }

  /** What is open of a page is unread, or the page when nothing is. */
  private giveUp(page: number): void {
    const open = this.openOf(page).map(({ piece }) => piece);
    const pieces = open.length > 0 ? open : [wholePiece(page, this.turnOf(page))];
    this.page(page).out = true;
    this.dropOpen(page);
    this.clear(page);
    this.run.notice({ pieces_unread: pieces.length });
    this.run.setAside(pieces);
  }

  giveUpAll(): void {
    for (const page of this.left()) this.giveUp(page);
  }

  private hold(page: number, held: 'some' | 'unknown'): void {
    const { state } = this.run;
    this.page(page).held = held;
    this.dropOpen(page);
    this.clear(page);
    state.unread = state.unread.filter((piece) => piece.page !== page || !isPicture(piece));
    this.run.setAside([wholePiece(page, 0)]);
    this.run.notice({ pictures_held_back: 1 });
  }

  // ---------- the pictures at hand ----------

  /** No picture of the page is needed any more. */
  private clear(page: number): void {
    for (const [id, { picture }] of this.hand) {
      if (picture.page === page) this.hand.delete(id);
    }
  }

  /** A piece was answered, cut in two or given up. A picture that a look of the page could still need
   * stays: it is not drawn a second time. */
  private drop(piece: PicturePiece): void {
    if (this.isFinished(piece.page)) this.clear(piece.page);
    else if (this.known(piece.page)?.looked || piece.id !== this.lookPiece(piece.page).id) {
      this.hand.delete(piece.id);
    }
  }

  /** Whether a picture is still the one that was judged. If not, those of its page at hand are
   * dropped, and the page rests until the next run, as after a drawing that failed. */
  isAsDrawn(page: number, { picture, digest }: AtHand): boolean {
    if (digestOf(picture) === digest) return true;
    if (this.isFinished(page)) return false;
    this.clear(page);
    this.unsent.delete(page);
    this.resting.add(page);
    if (!(this.page(page).draws < this.run.limits.drawTries)) this.giveUp(page);
    return false;
  }

  /** A turn with a picture of the page is sent. */
  sent(page: number): void {
    this.page(page).draws = 0;
    this.unsent.delete(page);
  }

  /** The run ended for want of money: its drawings were not in vain by a fault of the page. */
  forgetUnsent(): void {
    for (const [page, draws] of this.unsent) this.page(page).draws -= draws;
    this.unsent.clear();
  }

  // ---------- a drawing ----------

  /** Whether the page can be drawn now. The first drawing of a run needs the time of a turn only. */
  private mayDraw(page: number): boolean {
    const { limits, signal, timeLeft } = this.run;
    const needed = limits.minTurnMs + (this.hasDrawn ? limits.drawMs : 0);
    if (this.busy || this.resting.has(page) || signal?.aborted) return false;
    return timeLeft() >= needed;
  }

  private widthAt(page: number, turn: Turn): number | null {
    const known = this.known(page);
    if (known?.width !== undefined && turn === this.turnOf(page)) return known.width;
    return drawnWidth(this.docPages.get(page) as DocPage, turn, this.run.limits);
  }

  /** How high the page is drawn: as it was, or by its size. */
  private heightAt(page: number, turn: Turn): number {
    const known = this.known(page);
    if (known?.height !== undefined && turn === this.turnOf(page)) return known.height;
    const { width, height } = this.docPages.get(page) as DocPage;
    const drawn = this.widthAt(page, turn) ?? 0;
    return Math.ceil(turn % 180 === 0 ? (height * drawn) / width : (width * drawn) / height);
  }

  /** Never rejected. The run's signal, the time of a drawing and that of the run end the wait. */
  private request(input: DrawInput): Promise<Answer> {
    const { signal, limits, timeLeft } = this.run;
    this.busy = true;
    this.hasDrawn = true;
    return new Promise<Answer>((resolve) => {
      const own = new AbortController();
      const end = (answer: Answer): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        resolve(answer);
      };
      const stop = (): void => {
        end({ how: 'again' });
        own.abort();
      };
      const timer = setTimeout(stop, Math.max(0, Math.min(limits.drawMs, timeLeft())));
      signal?.addEventListener('abort', stop, { once: true });
      const work = async (): Promise<Answer> => {
        const { source } = this.input.pictures as Pictures;
        // Read once: what is judged is what is used.
        const { page, turn, width, height, pieces, hiddenText } = await source.draw({
          ...input,
          signal: own.signal,
        });
        const stated = hiddenText === undefined ? {} : { hiddenText };
        const drawn = { page, turn, width, height, pieces: [...pieces].map(readOnce), ...stated };
        return { how: 'drawn', drawn };
      };
      void work()
        .catch(
          (error: unknown): Answer => ({
            how: error instanceof NoPictureError && error.how === 'never' ? 'never' : 'again',
          }),
        )
        .then((answer) => {
          this.busy = false;
          end(answer);
        });
    });
  }

  /** The one way a picture comes in. Null: none that may be used, and the page is dealt with. */
  private async drawn(page: number, turn: Turn, cut: Cut): Promise<DrawnPieces | null> {
    const { limits } = this.run;
    const width = this.widthAt(page, turn);
    if (width === null) {
      this.giveUp(page);
      return null;
    }
    const known = this.page(page);
    known.draws += 1;
    const input = { page, turn, width, cut };
    const answer = await this.request(input);
    const isItsTurn = turn === this.turnOf(page);
    const height = isItsTurn ? known.height : undefined;
    const how =
      answer.how === 'drawn'
        ? checkDrawn(height === undefined ? input : { ...input, height }, answer.drawn)
        : answer.how;
    if (how === 'never' || how === 'refused') {
      this.giveUp(page);
      return null;
    }
    if (answer.how !== 'drawn' || how !== 'fits') {
      this.resting.add(page);
      if (!(known.draws < limits.drawTries)) this.giveUp(page);
      return null;
    }
    const held = heldBack(answer.drawn.hiddenText);
    if (held !== null) {
      this.hold(page, held);
      return null;
    }
    this.unsent.set(page, (this.unsent.get(page) ?? 0) + 1);
    if (isItsTurn) Object.assign(known, { width, height: answer.drawn.height });
    return answer.drawn;
  }

  private keep(pieces: readonly Piece[], drawn: DrawnPieces): void {
    for (const [at, picture] of drawn.pieces.entries()) {
      this.hand.set((pieces[at] as Piece).id, {
        picture,
        height: drawn.height,
        digest: digestOf(picture),
      });
    }
  }

  // ---------- a look ----------

  /** What a look shows, always as the page lies in the file: all of it, or its first band. */
  private lookPiece(page: number): PicturePiece {
    const { limits } = this.run;
    if (!isTall(this.docPages.get(page) as DocPage, 0, limits)) return wholePiece(page, 0);
    const height = this.heightAt(page, 0);
    return bandPiece(page, 0, bandStrips(height, limits)[0] as Strip, height);
  }

  /** A `whole` piece that failed at its smallest: the page's own look says how it goes on. */
  private waitsForLook({ piece, tries }: PictureEntry): boolean {
    const { triesAtSmallest } = this.run.limits;
    return piece.kind === 'whole' && !(tries < triesAtSmallest) && !this.known(piece.page)?.looked;
  }

  /** The page to look at now: the first ones until entries are found, then one whose pieces are all
   * answered without a row, or whose whole picture could not be read. */
  toLookAt(mayAsk: (page: number) => boolean): PictureItem | undefined {
    const assumed = this.assumed();
    for (const page of this.left()) {
      if (this.unmeasured.has(page)) continue;
      const wants = this.known(page)?.planned
        ? this.openOf(page).every((entry) => this.waitsForLook(entry))
        : assumed === undefined && !this.known(page)?.looked;
      if (!wants || !mayAsk(page)) continue;
      const hand = this.hand.get(this.lookPiece(page).id) ?? null;
      if (hand || this.mayDraw(page)) return { page, entry: null, hand };
    }
    return undefined;
  }

  async drawLook(page: number): Promise<void> {
    const piece = this.lookPiece(page);
    const cut: Cut =
      piece.kind === 'whole'
        ? 'whole'
        : { strips: [{ from: piece.y0, share: piece.y1 - piece.y0 }] };
    const drawn = await this.drawn(page, 0, cut);
    if (drawn) this.keep([piece], drawn);
  }

  /** A look failed: once more, then the page is unread. */
  lookFailed(page: number): void {
    const known = this.page(page);
    known.lookTries += 1;
    if (!(known.lookTries < this.run.limits.openingTries)) this.giveUp(page);
  }

  /** What a look said. Of a tall page it saw the first band only, so `none` settles that band, not the
   * page: the rest is asked in bands, and no layout is taken from it. */
  looked(page: number, { layout, turn }: { layout: Layout; turn: Turn }): void {
    const { state } = this.run;
    const known = this.page(page);
    const isFirst = !known.planned;
    const failed = this.openOf(page);
    const before = this.turnOf(page);
    const others = Object.values(state.pictures ?? {}).some((other) => other.looked);
    const shown = this.lookPiece(page);
    const isPartEmpty = layout === 'none' && shown.kind === 'band';
    known.looked = true;
    if (isPartEmpty) delete known.layout;
    else known.layout = layout;
    if (layout === 'none' && !isPartEmpty) {
      this.dropOpen(page);
      this.clear(page);
      // The document has no entries: nobody shall think that the other pages were read. But an earlier
      // page that waits for its drawing can still show some.
      const isDocumentsFirst = isFirst && !others && this.left().every((other) => other > page);
      if (isDocumentsFirst && this.onlyPictures) this.giveUpAll();
      return;
    }
    if (!isFirst && turn === before) {
      // Read as it stands. Of a whole picture that failed the bands are asked, but not of cards,
      // which a band would cut, nor when the look saw nothing of it.
      if (failed.length > 0 && (layout === 'cards' || isPartEmpty)) this.giveUp(page);
      else if (failed.length > 0) {
        this.dropOpen(page);
        delete known.planned;
      }
      this.clear(page);
      return;
    }
    if (isPartEmpty && failed.length > 0) {
      // A whole picture at another turn that nobody could read: an empty part says nothing of it.
      this.run.notice({ pieces_unread: failed.length });
      this.run.setAside(failed.map(({ piece }) => piece));
    }
    this.dropOpen(page);
    delete known.planned;
    this.setTurn(page, turn);
    if (isPartEmpty && turn === shown.turn && !state.done.includes(shown.id)) {
      state.done.push(shown.id);
    }
    const whole = this.hand.get(wholePiece(page, 0).id);
    this.clear(page);
    const kind = this.cutBefore(page, this.settledIds()) ?? this.kindOf(page);
    if (whole && turn === 0 && kind === 'whole') {
      const width = this.widthAt(page, turn);
      if (width !== null) Object.assign(known, { width, height: whole.height });
      this.plan(page, [wholePiece(page, 0)]);
      this.hand.set(wholePiece(page, 0).id, whole);
    }
  }

  // ---------- the pieces ----------

  private plan(page: number, pieces: readonly PicturePiece[]): void {
    const settled = this.settledIds();
    this.page(page).planned = true;
    this.unmeasured.delete(page);
    this.open(pieces.flatMap((piece) => this.unsettled(piece, settled)));
  }

  /** What of a piece is neither read nor given up, so that no row is asked, paid or given twice: all
   * of it, but where a part of the page is settled before (`repair`). Of a band that was halved, as
   * its halves in `settled` or in `tries` show, the halves left. `tries`: of the pieces open so far. */
  private unsettled(
    piece: PicturePiece,
    settled: ReadonlySet<string>,
    tries: ReadonlyMap<string, number> = new Map(),
    height = this.known(piece.page)?.height ?? 0,
  ): PictureEntry[] {
    if (settled.has(piece.id) || settled.has(wholePiece(piece.page, piece.turn).id)) return [];
    const halvesOf = (one: PicturePiece): readonly BandPiece[] =>
      (one.kind === 'band' && halveBand(one, height, this.run.limits)) || [];
    const isKnown = (one: BandPiece): boolean =>
      settled.has(one.id) || tries.has(one.id) || halvesOf(one).some(isKnown);
    const halves = halvesOf(piece);
    return halves.some(isKnown)
      ? halves.flatMap((half) => this.unsettled(half, settled, tries, height))
      : [{ piece, tries: tries.get(piece.id) ?? 0 }];
  }

  /** What can be asked now, drawn or to be drawn. */
  items(): PictureItem[] {
    const assumed = this.assumed();
    return this.left().flatMap((page): PictureItem[] => {
      const known = this.known(page);
      if (!known?.planned || this.unmeasured.has(page)) {
        const isKnown = known?.planned || known?.looked || assumed !== undefined;
        return isKnown && this.mayDraw(page) ? [{ page, entry: null, hand: null }] : [];
      }
      return this.openOf(page)
        .filter((entry) => !this.waitsForLook(entry))
        .map((entry) => ({ page, entry, hand: this.hand.get(entry.piece.id) ?? null }))
        .filter(({ hand }) => hand !== null || this.mayDraw(page))
        .sort((a, b) => topOf(a.entry.piece) - topOf(b.entry.piece));
    });
  }

  /** Draws the pieces of a page that are not at hand; of a page without pieces, all of them. */
  async draw(page: number): Promise<void> {
    if (!this.known(page)?.planned || this.unmeasured.has(page)) return this.drawFirst(page);
    const { stripsPerDraw } = this.run.limits;
    const missing = this.openOf(page)
      .filter((entry) => !this.waitsForLook(entry) && !this.hand.has(entry.piece.id))
      .map(({ piece }) => piece)
      .sort((a, b) => topOf(a) - topOf(b));
    const turn = this.turnOf(page);
    const whole = missing.find((piece) => piece.kind === 'whole');
    if (whole) {
      const drawn = await this.drawn(page, turn, 'whole');
      if (drawn) this.keep([whole], drawn);
      return;
    }
    const height = this.heightAt(page, turn);
    const bands = missing
      .filter((piece): piece is BandPiece => piece.kind === 'band')
      .slice(0, stripsPerDraw);
    const strips = bands.map((piece) => stripOfRows(piece, height));
    const drawn = await this.drawn(page, turn, { strips });
    if (drawn) this.keep(bands, drawn);
  }

  /** The first drawing for its pieces, which are made with it; also of a page whose height was lost. */
  private async drawFirst(page: number): Promise<void> {
    const { limits } = this.run;
    const known = this.known(page);
    // Its own look, and how it was cut before, say more than the look of another page.
    const settled = this.settledIds();
    const isOwn = known?.looked || known?.planned || this.cutBefore(page, settled) !== undefined;
    const turn = isOwn ? this.turnOf(page) : (this.assumed()?.turn ?? 0);
    this.setTurn(page, turn);
    const kind = this.cutBefore(page, settled) ?? this.kindOf(page);
    if (kind === 'whole') {
      const drawn = await this.drawn(page, turn, 'whole');
      if (!drawn) return;
      const pieces = this.piecesOf(page, kind, drawn.height);
      this.plan(page, pieces);
      this.keep(pieces, drawn);
      return;
    }
    const isUsual =
      limits.bandRows === LIMITS.bandRows && limits.bandOverlapRows === LIMITS.bandOverlapRows;
    const expected = this.heightAt(page, turn);
    const strips = bandStrips(expected, limits);
    const cut: Cut = isUsual ? 'bands' : { strips: strips.slice(0, limits.stripsPerDraw) };
    const drawn = await this.drawn(page, turn, cut);
    if (!drawn) return;
    const pieces = this.piecesOf(page, kind, drawn.height);
    this.plan(page, pieces);
    // Strips of a height that it has not are those of other rows: the pieces are drawn anew.
    if (isUsual || drawn.height === expected) this.keep(pieces, drawn);
  }

  /** The piece was read. */
  answered(piece: PicturePiece, rows: number): void {
    this.page(piece.page).rows += rows;
    this.drop(piece);
  }

  /** A piece failed and was taken: what is asked instead is open now. False: nothing. */
  failed(entry: PictureEntry): boolean {
    const instead = this.afterFailure(entry);
    if (instead.length > 0) this.open(instead);
    return instead.length > 0;
  }

  private afterFailure({ piece, tries }: PictureEntry): PictureEntry[] {
    const { limits } = this.run;
    const height = this.known(piece.page)?.height ?? 0;
    const halves = piece.kind === 'band' ? halveBand(piece, height, limits) : null;
    if (halves) return halves.map((half) => ({ piece: half, tries: 0 }));
    const again = { piece, tries: tries + 1 };
    return again.tries < limits.triesAtSmallest || this.waitsForLook(again) ? [again] : [];
  }

  /** After the state has what came of a failed piece. */
  settled(piece: PicturePiece): void {
    if (!this.openOf(piece.page).some((entry) => entry.piece.id === piece.id)) this.drop(piece);
  }
}
