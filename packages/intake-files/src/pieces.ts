/** So many pieces are held before they are joined: a value folded 10 million times is one string. */
const CHUNK = 4_096;

/** A text that comes in pieces. Most come in one, and a file may have millions, so it is light. */
export class Pieces {
  #first: string | undefined;
  #chunks: string[] | undefined;
  #last: string[] | undefined;

  push(piece: string): void {
    if (this.#first === undefined) {
      this.#first = piece;
      return;
    }
    this.#last ??= [];
    if (this.#last.push(piece) < CHUNK) return;
    this.#chunks ??= [];
    this.#chunks.push(this.#last.join(''));
    this.#last = [];
  }

  text(): string {
    const first = this.#first ?? '';
    // Joined in one step: a sum of strings would be copied once more where it is read.
    return this.#last ? [first, ...(this.#chunks ?? []), ...this.#last].join('') : first;
  }
}
