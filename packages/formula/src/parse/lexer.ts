// The lexer of the formula language (docs/FORMULAS.md, "Tokens" and "Words"). Chevrotain cuts
// the text into tokens; every word is then classified into a function name, a keyword, a name
// or a bad word. A character that starts no token becomes a `Bad` token, so the parser reports
// it as the unexpected token wherever it stands (the lexer itself never fails).
import { createToken, createTokenInstance, type IToken, Lexer, type TokenType } from 'chevrotain';

/** Spaces, tabs and line breaks ("Characters, positions and white space"). */
const WhiteSpace = createToken({
  name: 'WhiteSpace',
  pattern: /[ \t\r\n]+/,
  group: Lexer.SKIPPED,
  line_breaks: true,
});

export const Num = createToken({ name: 'Num', pattern: /[0-9]+(?:\.[0-9]+)?/ });
/** `""` inside a text is one quote; a text may hold line breaks; no other escape. */
export const Text = createToken({ name: 'Text', pattern: /"(?:[^"]|"")*"/, line_breaks: true });
/** One token, dots included; classified by `classify`. Never reaches the parser. */
const Word = createToken({
  name: 'Word',
  pattern: /[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*/,
});

export const CmpOp = createToken({ name: 'CmpOp', pattern: Lexer.NA });
export const AddOp = createToken({ name: 'AddOp', pattern: Lexer.NA });
export const MulOp = createToken({ name: 'MulOp', pattern: Lexer.NA });

const NotEq = createToken({ name: 'NotEq', pattern: '<>', categories: [CmpOp] });
const LessEq = createToken({ name: 'LessEq', pattern: '<=', categories: [CmpOp] });
const GreaterEq = createToken({ name: 'GreaterEq', pattern: '>=', categories: [CmpOp] });
const Less = createToken({ name: 'Less', pattern: '<', categories: [CmpOp] });
const Greater = createToken({ name: 'Greater', pattern: '>', categories: [CmpOp] });
const Equals = createToken({ name: 'Equals', pattern: '=', categories: [CmpOp] });
export const Amp = createToken({ name: 'Amp', pattern: '&' });
const Plus = createToken({ name: 'Plus', pattern: '+', categories: [AddOp] });
export const Minus = createToken({ name: 'Minus', pattern: '-', categories: [AddOp] });
const Star = createToken({ name: 'Star', pattern: '*', categories: [MulOp] });
const Slash = createToken({ name: 'Slash', pattern: '/', categories: [MulOp] });
export const LParen = createToken({ name: 'LParen', pattern: '(' });
export const RParen = createToken({ name: 'RParen', pattern: ')' });
export const Comma = createToken({ name: 'Comma', pattern: ',' });

/**
 * A character that starts no token; a character outside the basic plane is both its units. A
 * custom matcher, so the lexer's first-character optimisation never leaves a character out.
 */
export const Bad = createToken({
  name: 'Bad',
  pattern: {
    exec: (text: string, offset: number): [string] | null => {
      const unit = text.charCodeAt(offset);
      if (Number.isNaN(unit)) return null;
      const pair =
        unit >= 0xd800 && unit <= 0xdbff && /[\uDC00-\uDFFF]/.test(text[offset + 1] ?? '');
      return [text.slice(offset, offset + (pair ? 2 : 1))];
    },
  },
  line_breaks: true,
});

// Classes of a word, produced by `classify` (never matched by the Chevrotain lexer itself).
export const Func = createToken({ name: 'Func', pattern: Lexer.NA });
export const Name = createToken({ name: 'Name', pattern: Lexer.NA });
export const BadWord = createToken({ name: 'BadWord', pattern: Lexer.NA });
export const KwTrue = createToken({ name: 'KwTrue', pattern: Lexer.NA });
export const KwFalse = createToken({ name: 'KwFalse', pattern: Lexer.NA });
export const KwBlank = createToken({ name: 'KwBlank', pattern: Lexer.NA });
export const KwAnd = createToken({ name: 'KwAnd', pattern: Lexer.NA });
export const KwOr = createToken({ name: 'KwOr', pattern: Lexer.NA });
export const KwNot = createToken({ name: 'KwNot', pattern: Lexer.NA });
export const KwWhere = createToken({ name: 'KwWhere', pattern: Lexer.NA });

const LEXED: TokenType[] = [
  WhiteSpace,
  Num,
  Text,
  Word,
  NotEq,
  LessEq,
  GreaterEq,
  Less,
  Greater,
  Equals,
  Amp,
  Plus,
  Minus,
  Star,
  Slash,
  LParen,
  RParen,
  Comma,
  Bad,
];

/** Every token type the parser sees. */
export const PARSER_TOKENS: TokenType[] = [
  CmpOp,
  AddOp,
  MulOp,
  ...LEXED.filter((t) => t !== WhiteSpace && t !== Word),
  Func,
  Name,
  BadWord,
  KwTrue,
  KwFalse,
  KwBlank,
  KwAnd,
  KwOr,
  KwNot,
  KwWhere,
];

const KEYWORDS: Readonly<Record<string, TokenType>> = {
  TRUE: KwTrue,
  FALSE: KwFalse,
  BLANK: KwBlank,
  AND: KwAnd,
  OR: KwOr,
  NOT: KwNot,
  WHERE: KwWhere,
};

const FUNCTION_NAME = /^[A-Z][A-Z0-9_]*$/;
const NAME = /^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*$/;

const lexer = new Lexer(LEXED, { positionTracking: 'onlyOffset', ensureOptimizations: false });

/** The class of a word ("Words: names, keywords and function names"), in the order given there. */
function classify(word: string, followedByParen: boolean): TokenType {
  if (followedByParen) {
    if (FUNCTION_NAME.test(word)) return Func;
    return NAME.test(word) ? Name : BadWord;
  }
  if (Object.hasOwn(KEYWORDS, word)) return KEYWORDS[word] as TokenType;
  return NAME.test(word) ? Name : BadWord;
}

/** The tokens of `src`, white space left out and every word classified. Never fails. */
export function lexFormula(src: string): IToken[] {
  const { tokens } = lexer.tokenize(src);
  return tokens.map((t) => {
    if (t.tokenType !== Word) return t;
    const type = classify(t.image, src[t.startOffset + t.image.length] === '(');
    return createTokenInstance(
      type,
      t.image,
      t.startOffset,
      t.endOffset ?? t.startOffset,
      0,
      0,
      0,
      0,
    );
  });
}
