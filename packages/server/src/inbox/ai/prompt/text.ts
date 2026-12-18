// Small helpers of the reply prompt (TINB3S03, QINB.43). Ported from the owner's Customer-Support
// repository (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/ai/src/prompt/text.ts` and, for
// `templateValues` and `fillTemplate`, `packages/ai/src/prompt/business-block.ts`; owner's own
// code). Changes: `optionText` and `optionLabel` are left out (they read the labels of the
// source's settings registry, which is not ported); `usd` becomes `amountText`, an amount in minor
// units with its ISO 4217 code; `fillTemplate` reads the business name and the bot's name from
// `InboxAiSettings` and fills the source's `renderTemplate` pattern itself.
//
// Everything here is deterministic: the same input gives the same bytes, which is what the
// prompt cache needs.
import { currencyDigits } from '@erp/money';
import { inboxText } from '../../text.ts';
import type { InboxAiSettings } from '../settings.ts';

/** Drops control characters other than tab, newline and carriage return. */
function withoutControlCharacters(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) out += char;
  }
  return out;
}

/**
 * Text from outside (a customer, a lead, a member's note) made safe to place inside a delimited
 * block: angle brackets become look-alikes so the text cannot close the block or open one of its
 * own, and control characters are dropped.
 */
export function dataText(value: string): string {
  return withoutControlCharacters(value)
    .replaceAll('<', '‹')
    .replaceAll('>', '›')
    .replaceAll(/\r\n?/g, '\n')
    .trim();
}

/** `dataText` on one line: for titles and attribute values. */
export function dataLine(value: string): string {
  return dataText(value).replaceAll(/\s+/g, ' ').replaceAll('"', "'");
}

/** `dataLine` cut to a length: for values a customer controls that sit in a system message. */
export function dataShort(value: string, max: number): string {
  const line = dataLine(value);
  return line.length <= max ? line : `${line.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** "a, b and c" */
export function listOf(items: readonly string[], conjunction = 'and'): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${conjunction} ${items.at(-1)}`;
}

/** Parts joined with newlines, skipping the ones that are null, undefined, false or empty. */
export function lines(...parts: readonly (string | null | undefined | false)[]): string {
  return parts
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join('\n');
}

/**
 * An amount in minor units with its currency, as the prompt states it: "USD 1,200.50". The
 * currency's number of decimals is the platform's (`currencyDigits` of `@erp/money`), the same
 * one the amount was stored with.
 */
export function amountText(amountMinor: number, currency: string): string {
  const digits = currencyDigits(currency);
  const amount = amountMinor / 10 ** digits;
  return `${currency} ${amount.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : digits,
    maximumFractionDigits: digits,
  })}`;
}

/** "Summit Roofing Co.." reads badly: two periods in a row (not an ellipsis) become one. */
export function collapseDots(value: string): string {
  return value.replaceAll(/(?<!\.)\.\.(?!\.)/g, '.');
}

/** "an on-site estimate", "a phone call". */
export function withArticle(noun: string): string {
  return `${/^[aeiou]/i.test(noun.trim()) ? 'an' : 'a'} ${noun.trim()}`;
}

/** "1 message", "2 messages". */
export function countOf(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** A `{{name}}` placeholder of a text setting (the pattern `settings.ts` checks). */
const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** The placeholders a text setting may use, filled in for this business. */
export function templateValues(settings: InboxAiSettings): Record<string, string | null> {
  return {
    // A business without a name yet: the catalog's stand-in, never a raw placeholder.
    business_name:
      settings.business.name.length > 0
        ? settings.business.name
        : inboxText('ai.businessNameFallback'),
    bot_name: settings.persona.botName,
  };
}

/**
 * `text` with each `{{name}}` replaced by `values[name]`; a placeholder without a value stays as
 * written (the source's `renderTemplate`).
 */
export function renderTemplate(
  text: string,
  values: Readonly<Record<string, string | number | null | undefined>>,
): string {
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    return value === undefined || value === null ? whole : String(value);
  });
}

/** A text setting with its placeholders filled in for this business. */
export function fillTemplate(template: string, settings: InboxAiSettings): string {
  return collapseDots(renderTemplate(template, templateValues(settings))).trim();
}
