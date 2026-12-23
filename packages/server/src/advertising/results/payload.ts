/**
 * What a request holds (Q41.1711). Pure, and the only place that builds a `WireResult`. The input
 * has no member for a name, an address, a record id or any free text.
 */
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import type { Leave } from './consent.ts';
import { isMoneyValue, type MoneyValue } from './value.ts';
import type { ResultKind, ResultPlatform, WireResult } from './wire-shape.ts';

export interface SentWith {
  clickId: string | null;
  leadId: boolean;
  hashes: boolean;
  consent: 'granted' | 'unknown';
  rule: string;
}

type ClickIdName = keyof WireResult['clickIds'];

const CLICK_IDS: Readonly<Record<ResultPlatform, readonly ClickIdName[]>> = {
  google: ['gclid', 'gbraid', 'wbraid'],
  meta: ['fbclid'],
  microsoft: ['msclkid'],
  tiktok: ['ttclid'],
  linkedin: ['li_fat_id'],
};

/** Fewer digits than this stand in ids by chance and are no phone number. */
const MIN_PHONE_DIGITS = 6;

/** Normalises wide characters and Arabic or Persian digits. */
const plain = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 15));

/** The digit strings of which an id may hold none. */
function phoneForms(phone: string | null): string[] {
  if (typeof phone !== 'string') return [];
  const text = plain(phone);
  // A field with an extension or a second number holds each of its numbers too.
  const parts = [text, ...text.split(/[\p{L},;:/|&#\n]|(?=\+)/u)];
  return parts.flatMap((part) => {
    const digits = part.replace(/\D/g, '').replace(/^0+/, '');
    // Without the country code, as the library reads it. A number stored without `+` may begin with
    // one too. A code the library does not know has at most three digits.
    const national =
      parsePhoneNumberFromString(`+${digits}`)?.nationalNumber ??
      (/^\D*(\+|00)/.test(part) ? digits.slice(Math.max(0, Math.min(3, digits.length - 8))) : '');
    return [digits, national.replace(/^0+/, '')].filter((form) => form.length >= MIN_PHONE_DIGITS);
  });
}

/** The text as it is, and after each time percent encoding is taken off, as often as it was put on. */
function readings(text: string): string[] {
  const all = [text];
  for (let current = text; ; ) {
    const next = current.replace(/%([0-9a-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
    if (next === current) return all;
    all.push(next);
    current = next;
  }
}

/** The id, or null when it is none or could be the person's address or number. */
function safeId(id: unknown, phone: readonly string[]): string | null {
  if (typeof id !== 'string' || id === '') return null;
  const holds = readings(id).some((read) => {
    // A blank, a control character or a letter outside ASCII: text, not an id.
    if (/[^\x21-\x7e]|@/.test(read)) return true;
    const digits = read.replace(/\D/g, '');
    return phone.some((form) => digits.includes(form));
  });
  return holds ? null : id;
}

/** Meta's click id with the instant of the click; a ready one stays. */
function fbclidOf(id: string, landedAt: string | null, originAt: string): string | null {
  if (/^fb\.\d\.\d{13}\.[\w-]+(\.[A-Za-z][\w-]*)?$/.test(id)) return id;
  const landed = Date.parse(landedAt ?? '');
  const at = Number.isNaN(landed) ? Date.parse(originAt) : landed;
  return Number.isNaN(at) ? null : `fb.1.${at}.${id}`;
}

const textOrNull = (text: unknown): string | null =>
  typeof text === 'string' && text.trim() !== '' ? text : null;

export function resultPayload(input: {
  platform: ResultPlatform;
  eventKey: string;
  kind: ResultKind;
  at: string;
  value: MoneyValue | null;
  clickIds: Readonly<Record<string, string>>;
  platformLeadId: string | null;
  landedAt: string | null;
  originAt: string;
  email: string | null;
  phone: string | null;
  leave: Extract<Leave, { leaves: true }>;
}): { ok: true; result: WireResult; sentWith: SentWith } | { ok: false; reason: 'no_id' } {
  const { platform, kind, leave, landedAt, originAt } = input;
  const nothing = { ok: false, reason: 'no_id' } as const;
  if (leave?.leaves !== true) return nothing;
  const phone = phoneForms(input.phone);

  const clickIds: WireResult['clickIds'] = {};
  let clickId: ClickIdName | null = null;
  for (const name of CLICK_IDS[platform]) {
    const id = safeId(input.clickIds?.[name], phone);
    const sent = id !== null && name === 'fbclid' ? fbclidOf(id, landedAt, originAt) : id;
    if (sent === null) continue;
    clickIds[name] = sent;
    clickId ??= name;
  }
  const platformLeadId = safeId(input.platformLeadId, phone);

  const hashes = leave.hashes === true;
  const email = hashes ? textOrNull(input.email) : null;
  const number = hashes ? textOrNull(input.phone) : null;
  const matched = clickId !== null || platformLeadId !== null || email !== null || number !== null;
  if (!matched || (platform === 'tiktok' && platformLeadId === null)) return nothing;

  const value = kind === 'won' && isMoneyValue(input.value) ? input.value : null;
  return {
    ok: true,
    result: {
      key: input.eventKey,
      kind,
      at: input.at,
      valueMinor: value?.valueMinor ?? null,
      currency: value?.currency ?? null,
      clickIds,
      platformLeadId,
      email,
      phone: number,
      consent: leave.consent,
    },
    sentWith: {
      clickId,
      leadId: platformLeadId !== null,
      hashes: email !== null || number !== null,
      consent: leave.consent,
      rule: leave.rule,
    },
  };
}
