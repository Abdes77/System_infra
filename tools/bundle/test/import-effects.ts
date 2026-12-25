// Reads what a module does when it is imported, for the packages whose `package.json` says that it
// does nothing (`ui-side-effects.test.ts`, `blocks-side-effects.test.ts`). The formatter puts each
// top-level statement at column 0, so every such line is read: one that is no declaration, and a
// constant made by a call that is not known to be pure, is an effect.

/** A declaration, or the end or a comment of one. */
const DECLARATION =
  /^(?:import [\w{*]|export |(?:async )?function |const |interface |type |[})>\]]|\/\/|\/\*| )/;

export interface Known {
  /** What a constant may call: these only make a value. */
  pure: RegExp;
  /** Whole lines that may stand: statements on what their own module exports, and directives. */
  own?: readonly string[];
  /** The package declares classes at the top level. */
  classes?: boolean;
}

/** The top-level statements of a module that may do something when it is imported. */
export function effects(source: string, { pure, own = [], classes = false }: Known): string[] {
  const lines = source.split('\n');
  return lines.filter((line, i) => {
    if (line === '' || own.includes(line)) return false;
    if (!DECLARATION.test(line) && !(classes && line.startsWith('class '))) return true;
    // What a call on a finished list or object gives: `].map(…)`.
    if (/^[})\]]+\s*\??\./.test(line)) return true;
    // The formatter puts a long value on the next line.
    const whole = line.endsWith('=') ? `${line} ${(lines[i + 1] ?? '').trim()}` : line;
    const value = /^(?:export )?const .*? = (.*)$/.exec(whole)?.[1] ?? '';
    // A function: what it calls runs later.
    if (/^(?:async )?(?:<.*>)?(?:\w+|\(.*\).*) =>/.test(value)) return false;
    if (/^[[{(].*[\])}]\??\./.test(value)) return true;
    const called = /^(?:new )?([\w.]+)(?:<.*>)?\(/.exec(value)?.[1];
    return called !== undefined && called !== 'async' && !pure.test(called);
  });
}
