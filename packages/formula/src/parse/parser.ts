// The parser of the formula language (docs/FORMULAS.md, "Expressions and precedence", "Calls and
// WHERE", "Depth"). An LL(1) grammar on Chevrotain's embedded actions: every rule returns its
// tree node. Depth is counted while parsing and stops with `TooDeep` before a construct opens
// level 33, so no input can grow the stack further.
import { EmbeddedActionsParser, EOF, type IToken } from 'chevrotain';
import type { BinOp, Node, NodeAt } from '../types.ts';
import { FORMULA_LIMITS } from '../types.ts';
import {
  AddOp,
  Amp,
  CmpOp,
  Comma,
  Func,
  KwAnd,
  KwBlank,
  KwFalse,
  KwNot,
  KwOr,
  KwTrue,
  KwWhere,
  LParen,
  Minus,
  MulOp,
  Name,
  Num,
  PARSER_TOKENS,
  RParen,
  Text,
} from './lexer.ts';

/** Thrown when a construct would open level 33; `token` opens it. */
export class TooDeep extends Error {
  constructor(readonly token: IToken) {
    super('too_deep');
  }
}

/**
 * A parsed expression: its node and the text it covers with its own enclosing parentheses
 * (`s` to `e`). The node's `at` leaves those parentheses out; an operator node's `at` keeps the
 * parentheses of its operands, which are part of its text.
 */
type Item = { n: Node; s: number; e: number };

const end = (t: IToken): number => t.startOffset + t.image.length;
const item = (n: Node): Item => ({ n, s: (n.at as NodeAt)[0], e: (n.at as NodeAt)[1] });
const leaf = (t: IToken, n: Node): Item => item({ ...n, at: [t.startOffset, end(t)] });
const bin = (op: BinOp, l: Item, r: Item): Item =>
  item({ k: 'bin', op, l: l.n, r: r.n, at: [l.s, r.e] });
const un = (op: '-' | 'not', t: IToken, a: Item): Item =>
  item({ k: 'un', op, a: a.n, at: [t.startOffset, a.e] });

class FormulaParser extends EmbeddedActionsParser {
  private depth = 0;

  constructor() {
    super(PARSER_TOKENS, { maxLookahead: 1, recoveryEnabled: false });
    this.performSelfAnalysis();
  }

  /** Starts a new parse. */
  begin(tokens: IToken[]): void {
    this.depth = 0;
    this.input = tokens;
  }

  /** `token` opens one level of depth ("Depth"). */
  private enter(token: IToken): void {
    this.ACTION(() => {
      this.depth++;
      if (this.depth > FORMULA_LIMITS.depthMax) throw new TooDeep(token);
    });
  }

  private leave(): void {
    this.ACTION(() => {
      this.depth--;
    });
  }

  /** Level 1: `OR`. */
  readonly expression = this.RULE('expression', (): Item => {
    let l = this.SUBRULE(this.andExpr);
    this.MANY(() => {
      this.CONSUME(KwOr);
      const r = this.SUBRULE2(this.andExpr);
      l = this.ACTION(() => bin('or', l, r));
    });
    return l;
  });

  /** Level 2: `AND`. */
  private andExpr = this.RULE('andExpr', (): Item => {
    let l = this.SUBRULE(this.notExpr);
    this.MANY(() => {
      this.CONSUME(KwAnd);
      const r = this.SUBRULE2(this.notExpr);
      l = this.ACTION(() => bin('and', l, r));
    });
    return l;
  });

  /** Level 3: prefix `NOT`, which may repeat. */
  private notExpr = this.RULE(
    'notExpr',
    (): Item =>
      this.OR([
        {
          ALT: () => {
            const t = this.CONSUME(KwNot);
            this.enter(t);
            const a = this.SUBRULE(this.notExpr);
            this.leave();
            return this.ACTION(() => un('not', t, a));
          },
        },
        { ALT: () => this.SUBRULE(this.comparison) },
      ]),
  );

  /** Level 4: `=`, `<>`, `<`, `<=`, `>`, `>=`. */
  private comparison = this.RULE('comparison', (): Item => {
    let l = this.SUBRULE(this.concat);
    this.MANY(() => {
      const op = this.CONSUME(CmpOp);
      const r = this.SUBRULE2(this.concat);
      l = this.ACTION(() => bin(op.image as BinOp, l, r));
    });
    return l;
  });

  /** Level 5: `&`. */
  private concat = this.RULE('concat', (): Item => {
    let l = this.SUBRULE(this.additive);
    this.MANY(() => {
      this.CONSUME(Amp);
      const r = this.SUBRULE2(this.additive);
      l = this.ACTION(() => bin('&', l, r));
    });
    return l;
  });

  /** Level 6: `+`, `-`. */
  private additive = this.RULE('additive', (): Item => {
    let l = this.SUBRULE(this.multiplicative);
    this.MANY(() => {
      const op = this.CONSUME(AddOp);
      const r = this.SUBRULE2(this.multiplicative);
      l = this.ACTION(() => bin(op.image as BinOp, l, r));
    });
    return l;
  });

  /** Level 7: `*`, `/`. */
  private multiplicative = this.RULE('multiplicative', (): Item => {
    let l = this.SUBRULE(this.unary);
    this.MANY(() => {
      const op = this.CONSUME(MulOp);
      const r = this.SUBRULE2(this.unary);
      l = this.ACTION(() => bin(op.image as BinOp, l, r));
    });
    return l;
  });

  /** Level 8: unary `-`, which may repeat. */
  private unary = this.RULE(
    'unary',
    (): Item =>
      this.OR([
        {
          ALT: () => {
            const t = this.CONSUME(Minus);
            this.enter(t);
            const a = this.SUBRULE(this.unary);
            this.leave();
            return this.ACTION(() => un('-', t, a));
          },
        },
        { ALT: () => this.SUBRULE(this.operand) },
      ]),
  );

  /** Level 9: a literal, a name, a call or a parenthesised expression. */
  private operand = this.RULE(
    'operand',
    (): Item =>
      this.OR([
        {
          ALT: () => {
            const t = this.CONSUME(Num);
            return this.ACTION(() => leaf(t, { k: 'num', v: t.image }));
          },
        },
        {
          ALT: () => {
            const t = this.CONSUME(Text);
            return this.ACTION(() =>
              leaf(t, { k: 'text', v: t.image.slice(1, -1).replaceAll('""', '"') }),
            );
          },
        },
        {
          ALT: () => {
            const t = this.CONSUME(KwTrue);
            return this.ACTION(() => leaf(t, { k: 'bool', v: true }));
          },
        },
        {
          ALT: () => {
            const t = this.CONSUME(KwFalse);
            return this.ACTION(() => leaf(t, { k: 'bool', v: false }));
          },
        },
        {
          ALT: () => {
            const t = this.CONSUME(KwBlank);
            return this.ACTION(() => leaf(t, { k: 'blank' }));
          },
        },
        {
          ALT: () => {
            const t = this.CONSUME(Name);
            return this.ACTION(() => leaf(t, { k: 'name', path: t.image.split('.') }));
          },
        },
        { ALT: () => this.SUBRULE(this.call) },
        {
          ALT: () => {
            const open = this.CONSUME(LParen);
            this.enter(open);
            const inner = this.SUBRULE2(this.expression);
            const close = this.CONSUME(RParen);
            this.leave();
            return this.ACTION((): Item => ({ n: inner.n, s: open.startOffset, e: end(close) }));
          },
        },
      ]),
  );

  /** A function name, `(`, arguments, `)`; the first argument may carry `WHERE`. */
  private call = this.RULE('call', (): Item => {
    const fn = this.CONSUME(Func);
    const open = this.CONSUME(LParen);
    this.enter(open);
    const args: Node[] = [];
    let where: Node | undefined;
    this.OPTION(() => {
      const first = this.SUBRULE(this.expression);
      this.ACTION(() => args.push(first.n));
      this.OPTION2(() => {
        this.CONSUME(KwWhere);
        const condition = this.SUBRULE2(this.expression);
        this.ACTION(() => {
          where = condition.n;
        });
      });
      this.MANY(() => {
        this.CONSUME(Comma);
        const next = this.SUBRULE3(this.expression);
        this.ACTION(() => args.push(next.n));
      });
    });
    const close = this.CONSUME(RParen);
    this.leave();
    return this.ACTION((): Item => {
      const range: NodeAt = [fn.startOffset, end(close)];
      return item(
        where === undefined
          ? { k: 'call', fn: fn.image, args, at: range }
          : { k: 'call', fn: fn.image, args, where, at: range },
      );
    });
  });
}

let parser: FormulaParser | undefined;

export type ParseOutcome =
  | { ok: true; ast: Node }
  | { ok: false; kind: 'syntax' | 'too_deep'; token: IToken | undefined };

/** Parses classified tokens. A syntax error names the first unexpected token (`undefined` at
 * the end of the text). */
export function parseTokens(tokens: IToken[]): ParseOutcome {
  parser ??= new FormulaParser();
  parser.begin(tokens);
  try {
    const top = parser.expression();
    const error = parser.errors[0];
    if (error !== undefined) {
      const token = error.token.tokenType === EOF ? undefined : error.token;
      return { ok: false, kind: 'syntax', token };
    }
    return { ok: true, ast: top.n };
  } catch (e) {
    if (e instanceof TooDeep) return { ok: false, kind: 'too_deep', token: e.token };
    throw e;
  }
}
