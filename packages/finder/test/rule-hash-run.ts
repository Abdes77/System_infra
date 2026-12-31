// Registers the tests of the rule hash and of the pinned file. `rule-hash.test.ts` (happy-dom) and
// `rule-hash.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import texts from '../src/data/fixed-texts.json' with { type: 'json' };
import pinned from '../src/data/rule-hashes.json' with { type: 'json' };
import type { FinderChannel, FinderLanguage } from '../src/index.ts';
import {
  callerText,
  finishLetter,
  fixedTexts,
  LAW,
  lawRowOf,
  ruleHash,
  stopPage,
} from '../src/index.ts';
import { hashOfRule, type RuleRender, ruleParts } from '../src/internal/rule.ts';

const real: RuleRender = {
  texts: fixedTexts,
  complaint: (country, language) =>
    (texts.complaint as Record<string, Record<string, string>>)[country]?.[language] ?? null,
  finishLetter,
  stopPage,
  callerText,
};
const OPEN = LAW.filter((row) => row.open)
  .map((row) => `${row.country}:${row.channel}`)
  .sort();
const split = (name: string) => name.split(':') as [string, FinderChannel];

const hashWith = (name: string, over: Partial<RuleRender>) => {
  const [country, channel] = split(name);
  const parts = ruleParts(country, channel, { ...real, ...over });
  return hashOfRule(lawRowOf(country, channel), parts.texts, parts.rendered);
};
/** The open rows whose hash the changed functions move. */
const moved = (over: Partial<RuleRender>) =>
  OPEN.filter((name) => hashWith(name, over) !== ruleHash(...split(name)));

/** One letter of one text of a group in one language. */
const letterChanged = (
  group: 'letter' | 'stopPage' | 'caller',
  language: FinderLanguage,
  key: string,
): Partial<RuleRender> => ({
  texts: (asked) => {
    const copy = fixedTexts(asked);
    if (asked === language) {
      const texts = copy[group] as Record<string, string>;
      texts[key] = `${texts[key]}x`;
    }
    return copy;
  },
});
const openIn = (countries: string[], channel?: FinderChannel) =>
  OPEN.filter((name) => {
    const [country, its] = split(name);
    return countries.includes(country) && (channel === undefined || its === channel);
  });

/** What is wrong with a pinned file. */
function problems(file: Record<string, string>): string[] {
  const found = OPEN.filter((name) => file[name] !== ruleHash(...split(name))).map((name) => {
    const [country, channel] = split(name);
    return (
      `The approved text or rule of ${country} ${channel} changed. On every system this country ` +
      'is closed until a lawyer has approved the new text (HUMAN_TODO 39-1). If that is meant, ' +
      'put the new hash into src/data/rule-hashes.json and a line into docs/DECISIONS.md. ' +
      `New value: "${name}": "${ruleHash(country, channel)}"`
    );
  });
  for (const name of Object.keys(file)) {
    if (!OPEN.includes(name)) found.push(`${name} is not an open row: remove its line.`);
  }
  return found;
}

export function registerRuleHashTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('rule-hashes.json', () => {
    it('holds the hash of each open row, sorted, and no other', () => {
      expect(problems(pinned)).toEqual([]);
      expect(Object.keys(pinned)).toEqual(OPEN);
      expect(OPEN).toHaveLength(12);
    });

    it('fails with the message for a wrong, a missing and a surplus line', () => {
      const file: Record<string, string> = {
        ...pinned,
        'SE:email': '0'.repeat(32),
        'DE:email': 'x',
      };
      delete file['FI:call'];
      const found = problems(file);
      expect(found).toHaveLength(3);
      expect(found[0]).toContain('The approved text or rule of FI call changed.');
      expect(found[1]).toContain('The approved text or rule of SE email changed.');
      expect(found[1]).toContain('until a lawyer has approved the new text (HUMAN_TODO 39-1)');
      expect(found[1]).toContain(`"SE:email": "${ruleHash('SE', 'email')}"`);
      expect(found[2]).toContain('DE:email');
    });
  });

  describe('ruleHash', () => {
    it('is the hash of the row, the texts and what the code makes of them', () => {
      for (const name of OPEN) expect(hashWith(name, {})).toBe(ruleHash(...split(name)));
      expect(ruleHash('SE', 'email')).toMatch(/^[0-9a-f]{32}$/);
      expect(ruleHash('DE', 'email')).not.toBe(ruleHash('NL', 'email'));
    });

    it('has the caller text for calls only', () => {
      const email = ruleParts('SE', 'email', real);
      const call = ruleParts('SE', 'call', real);
      expect(JSON.stringify(email)).not.toContain(fixedTexts('sv').caller.no);
      expect(JSON.stringify(call.texts)).toContain(fixedTexts('sv').caller.no);
      expect(JSON.stringify(call.rendered)).toContain(fixedTexts('sv').caller.no);
      expect(moved(letterChanged('caller', 'sv', 'no'))).toEqual(openIn(['SE', 'FI'], 'call'));
    });

    it('moves for one letter of a group, only where the language is written', () => {
      expect(moved(letterChanged('letter', 'sv', 'who'))).toEqual(openIn(['SE', 'FI']));
      expect(moved(letterChanged('stopPage', 'fr', 'kept'))).toEqual(openIn(['FR', 'CA']));
      expect(moved(letterChanged('caller', 'nb', 'who'))).toEqual(openIn(['NO'], 'call'));
    });

    it('moves for one country complaint line', () => {
      const complaint: RuleRender['complaint'] = (country, language) =>
        `${real.complaint(country, language)}${country === 'IE' ? 'x' : ''}`;
      expect(moved({ complaint })).toEqual(openIn(['IE']));
    });

    it('moves when two duty lines change places in what is rendered', () => {
      const swapped: RuleRender['finishLetter'] = (draft, duties, fixed) => {
        const made = finishLetter(draft, duties, fixed);
        if (fixed.country !== 'NO') return made;
        const [first, second, ...rest] = made.text.split('\n');
        return { ...made, text: [second, first, ...rest].join('\n') };
      };
      expect(moved({ finishLetter: swapped })).toEqual(openIn(['NO']));
    });

    it('moves when the lines are joined to the letter in another way', () => {
      const joined: RuleRender['finishLetter'] = (draft, duties, fixed) => {
        const made = finishLetter(draft, duties, fixed);
        if (fixed.country !== 'SE' || draft.paragraphs.length === 0) return made;
        const at = made.text.lastIndexOf('\n\n');
        return { ...made, text: `${made.text.slice(0, at)}\n-- \n${made.text.slice(at + 2)}` };
      };
      expect(moved({ finishLetter: joined })).toEqual(openIn(['SE']));
    });

    it('covers every text of the languages of the country', () => {
      for (const name of OPEN) {
        const [country, channel] = split(name);
        const lines = (texts.complaint as Record<string, Record<string, string>>)[country] ?? {};
        const { texts: hashed } = ruleParts(country, channel, real);
        expect(Object.keys(hashed).sort()).toEqual(Object.keys(lines).sort());
        for (const language of Object.keys(lines) as FinderLanguage[]) {
          const { letter, stopPage, caller } = texts[language];
          const groups = channel === 'call' ? { letter, stopPage, caller } : { letter, stopPage };
          expect(hashed[language]).toEqual({ ...groups, complaint: lines[language] });
        }
      }
    });

    it('moves for a changed source day and a changed duty of the row', () => {
      const row = lawRowOf('GB', 'email');
      if (!row) throw new Error('no row');
      const { texts, rendered } = ruleParts('GB', 'email', real);
      const [source, ...sources] = row.sources;
      const later = { ...row, sources: [{ ...source, read: '2027-01-01' }, ...sources] };
      expect(hashOfRule(row, texts, rendered)).toBe(ruleHash('GB', 'email'));
      expect(hashOfRule(later, texts, rendered)).not.toBe(ruleHash('GB', 'email'));
      const fewer = { ...row, duties: row.duties.slice(1) };
      expect(hashOfRule(fewer, texts, rendered)).not.toBe(ruleHash('GB', 'email'));
    });
  });
}
