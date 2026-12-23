// The plan, its check and its hash (TLFKS03, design 9.1). `checkFinderPlan` takes anything, a
// model's answer or a person's form, and never throws.
import words from './data/plan-words.json' with { type: 'json' };
import { canonicalJson } from './internal/canonical.ts';
import { sameOwnDomain } from './internal/domain.ts';
import { fnv1a128Hex } from './internal/hash.ts';
import { toFinderLanguage } from './internal/languages.ts';
import { findPhrases, phraseList, wordsOf } from './internal/words.ts';
import type { FinderPlan, FinderPlanContext, FinderPlanProblem } from './types.ts';

const MAX_BYTES = 64 * 1024;
/** Fewer matching places give no share (design 4.2, rule 5). */
const MIN_PLACES = 200;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const COUNTRY = /^[A-Z]{2}$/;
const TAG = /^[A-Za-z]{2}(?:-[A-Za-z0-9]{1,8})*$/;
/** Written in full, without what a URL reader would mend: spaces, unseen characters, `\`, a third `/`. */
const HTTPS = /^https:\/\/(?!\/)[^\s\p{Cc}\p{Cf}\\]+$/iu;

/** Words cut at apostrophes too, so `l'âge` and `owner's` are found by their parts. */
const cut = (list: string[]): string[] => list.flatMap((word) => word.split("'"));

/** The phrases of all topics and all languages together. */
const phrasesOf = (topics: Record<string, Record<string, string>>): string[][] =>
  phraseList(Object.values(topics).flatMap(Object.values).join('|')).map(cut);

const PERSONAL = phrasesOf(words.personal);
const REFUSED_TRADES = phrasesOf(words.trades);
/** Ordinary phrases that hold a refused one; the longer phrase wins ("children's clothes"). */
const HARMLESS = phrasesOf(words.harmless);

const says = (text: string, phrases: string[][]): boolean =>
  findPhrases(cut(wordsOf(text)), { phrases, harmless: HARMLESS }).some(
    ({ list }) => list === 'phrases',
  );

/**
 * A copy of plain JSON data: every getter is read once, here. Undefined for what JSON cannot
 * hold, what contains itself, what throws when read and what is over 64 KiB.
 */
function copyOf(value: unknown): unknown {
  // A lower bound of the length, so that a huge value is left before it is written out.
  let least = 0;
  try {
    const text = JSON.stringify(value, function (this: unknown, key: string, item: unknown) {
      const list = Array.isArray(this);
      if (!list && ['undefined', 'function', 'symbol'].includes(typeof item)) return item;
      least += (list ? 0 : key.length) + (typeof item === 'string' ? item.length : 1);
      if (least > MAX_BYTES) throw new RangeError('too long');
      // JSON would write `null`, which some members allow; no member allows an empty object.
      if (typeof item === 'number' && !Number.isFinite(item)) return {};
      return item;
    });
    if (text === undefined || new TextEncoder().encode(text).length > MAX_BYTES) return undefined;
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type Check = (value: unknown, path: string) => void;

export function checkFinderPlan(
  value: unknown,
  ctx: FinderPlanContext,
): { plan: FinderPlan | null; problems: FinderPlanProblem[] } {
  const problems: FinderPlanProblem[] = [];
  const seen = new Set<string>();
  const add = (
    code: FinderPlanProblem['code'],
    path: string,
    severity: FinderPlanProblem['severity'] = 'error',
  ) => {
    const key = `${code} ${path}`;
    if (!seen.has(key)) problems.push({ code, path, severity });
    seen.add(key);
  };

  /** A missing member arrives as `undefined`, which no check accepts. */
  const object = (item: unknown, path: string, members: Record<string, Check>) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      add('shape', path);
      return;
    }
    const at = (name: string) => (path === '' ? name : `${path}.${name}`);
    const record = item as Record<string, unknown>;
    for (const [name, check] of Object.entries(members)) {
      check(Object.hasOwn(record, name) ? record[name] : undefined, at(name));
    }
    for (const name of Object.keys(record)) {
      if (!Object.hasOwn(members, name)) add('shape', at(name));
    }
  };
  const list = (
    item: unknown,
    path: string,
    min: number,
    max: number,
    each: (entry: unknown, path: string, index: number) => void,
  ) => {
    if (!Array.isArray(item)) {
      add('shape', path);
      return;
    }
    if (item.length < min || item.length > max) add('shape', path);
    for (const [index, entry] of item.entries()) each(entry, `${path}[${index}]`, index);
  };
  const need = (ok: boolean, path: string) => {
    if (!ok) add('shape', path);
  };
  const is =
    (...allowed: unknown[]): Check =>
    (item, path) =>
      need(allowed.includes(item), path);
  const whole = (item: unknown, path: string, min: number, max: number) =>
    need(Number.isInteger(item) && (item as number) >= min && (item as number) <= max, path);
  /** A text that is not blank and at most `max` characters; then `more` looks at it. */
  const text =
    (max: number, more?: (text: string, path: string) => void): Check =>
    (item, path) => {
      if (typeof item !== 'string') {
        add('shape', path);
        return;
      }
      const blank = item.trim() === '';
      if (blank || [...item].length > max) add('text_length', path);
      if (!blank) more?.(item, path);
    };
  const orNull =
    (check: Check): Check =>
    (item, path) => {
      if (item !== null) check(item, path);
    };
  /** A list's key: of the right form and not used before in that list. */
  const keyIn =
    (used: Set<string>): Check =>
    (item, path) => {
      need(typeof item === 'string' && KEY.test(item) && !used.has(item), path);
      if (typeof item === 'string') used.add(item);
    };

  const category = text(100, (name, path) => {
    if (!ctx.categories.includes(name)) add('category_unknown', path);
  });

  const place = (item: unknown, path: string, known: boolean | undefined) => {
    if (known === false) add('place_unknown', path);
    const city = (item as { city?: unknown } | null)?.city;
    object(item, path, {
      country: (country, at) => {
        if (typeof country !== 'string' || !COUNTRY.test(country)) add('shape', at);
        else if (!ctx.openCountries.includes(country)) add('country_closed', at);
      },
      region: orNull(text(100)),
      city: orNull(text(100)),
      postalPrefix: orNull(text(12)),
      radiusKm: orNull((radius, at) => {
        need(typeof city === 'string', at);
        whole(radius, at, 1, 100);
      }),
    });
  };

  const searches: Check = (item, path) => {
    const keys = new Set<string>();
    list(item, path, 1, 20, (search, at, i) =>
      object(search, at, {
        key: keyIn(keys),
        categories: (entries, p) => list(entries, p, 1, 50, category),
        places: (entries, p) =>
          list(entries, p, 1, 50, (entry, q, j) => place(entry, q, ctx.knownPlaces?.[i]?.[j])),
      }),
    );
    if (ctx.matching !== null && ctx.matching < MIN_PLACES) {
      add('too_few_places', path, 'warning');
    }
  };

  const exclude: Check = (item, path) =>
    object(item, path, {
      categories: (entries, p) => list(entries, p, 0, 200, category),
      names: (entries, p) => list(entries, p, 0, 200, text(200)),
      domains: (entries, p) => list(entries, p, 0, 200, text(253)),
    });

  const questions: Check = (item, path) => {
    const keys = new Set<string>();
    list(item, path, 0, 5, (question, at) =>
      object(question, at, {
        key: keyIn(keys),
        ask: text(200, (ask, p) => {
          if (says(ask, PERSONAL)) add('question_personal', p);
        }),
        wants: is('yes', 'no'),
        weight: is(1, 2, 3, 4, 5),
        must: is(true, false),
      }),
    );
  };

  const ownPage = (address: string): boolean => {
    if (!HTTPS.test(address)) return false;
    try {
      const url = new URL(address);
      if (url.username !== '' || url.password !== '') return false;
      return ctx.domains.some((domain) => sameOwnDomain(url.hostname, domain));
    } catch {
      return false;
    }
  };

  const offer: Check = (item, path) =>
    object(item, path, {
      what: text(300, (what, p) => {
        if (says(what, REFUSED_TRADES)) add('trade_refused', p);
      }),
      whyThem: text(300),
      facts: (entries, p) =>
        list(
          entries,
          p,
          1,
          10,
          text(100, (id, at) => {
            if (!ctx.facts.includes(id)) add('fact_unknown', at);
          }),
        ),
      url: text(500, (address, p) => {
        if (!ownPage(address)) add('url_domain', p);
      }),
    });

  const copy = copyOf(value);
  object(copy, '', {
    version: is(1),
    language: (tag, path) =>
      need(typeof tag === 'string' && TAG.test(tag) && toFinderLanguage(tag) !== null, path),
    sellsTo: is('businesses', 'both'),
    searches,
    exclude,
    questions,
    line: (line, path) => whole(line, path, 0, 1000),
    offer,
  });

  const refused = problems.some((problem) => problem.severity === 'error');
  return { plan: refused ? null : (copy as FinderPlan), problems };
}

export function finderPlanHash(plan: FinderPlan): string {
  return fnv1a128Hex(canonicalJson(plan));
}
