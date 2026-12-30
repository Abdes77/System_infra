// What may be sent, by the server's own rules (autobuild/archive/TWEM/steps/TWEM-wire.md, section 1, but lengths
// are code points: the lines "contract drift:" of docs/DECISIONS.md). A broken text or start form is
// answered by the server like any refusal, so the client checks first.
//
// EMAIL_PATTERN is copied from Zod 4.6.7 (zod/v4/core/regexes.js, `email`), MIT License,
// Copyright (c) 2025 Colin McDonnell.

import { WidgetClientError, type WidgetErrorField, type WidgetFileProblem } from './errors.ts';
import {
  EMAIL_MAX,
  KEY_PATTERN,
  NAME_MAX,
  PHONE_MAX,
  PHONE_MIN,
  TEXT_MAX,
  TOKEN_MAX_LENGTH,
} from './wire.ts';

export interface WidgetProfile {
  name?: string;
  email?: string;
  phone?: string;
}

const EMAIL_PATTERN =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
const PHONE_PATTERN = /^\+?[0-9 ().-]+$/;
const TOKEN_PATTERN = /^[\w.-]+$/;
// With the `u` flag a surrogate pair is one code point, so this finds only lone halves.
const LONE_SURROGATE = /\p{Surrogate}/u;
const CONTROL_NOT_SPACE = /(?!\s)\p{Cc}/u;

/** What was given for a field cannot be sent. */
export const fault = (field: WidgetErrorField, problem?: WidgetFileProblem) =>
  new WidgetClientError('invalid_input', { field, ...(problem && { problem }) });

function storable(text: string): boolean {
  return !text.includes('\u0000') && !LONE_SURROGATE.test(text);
}

/** The length as the server measures it: a surrogate pair counts once. */
export function lengthOf(text: string): number {
  return [...text].length;
}

function trimmed(value: unknown, field: WidgetErrorField): string {
  if (typeof value !== 'string') throw fault(field);
  return value.trim();
}

export function checkText(text: string): string {
  const out = trimmed(text, 'text');
  if (out === '' || lengthOf(out) > TEXT_MAX || !storable(out)) throw fault('text');
  return out;
}

function checkName(value: unknown): string {
  const given = trimmed(value, 'name');
  if (!storable(given) || CONTROL_NOT_SPACE.test(given)) throw fault('name');
  const out = given.replace(/\s+/g, ' ');
  if (out === '' || lengthOf(out) > NAME_MAX) throw fault('name');
  return out;
}

function checkEmail(value: unknown): string {
  const out = trimmed(value, 'email').toLowerCase();
  if (out.length > EMAIL_MAX || !EMAIL_PATTERN.test(out)) throw fault('email');
  return out;
}

function checkPhone(value: unknown): string {
  const out = trimmed(value, 'phone');
  if (out.length < PHONE_MIN || out.length > PHONE_MAX || !PHONE_PATTERN.test(out)) {
    throw fault('phone');
  }
  return out;
}

const PROFILE_CHECKS = [
  ['name', checkName],
  ['email', checkEmail],
  ['phone', checkPhone],
] as const;

/** The start form as it is sent: only the three members, trimmed, the absent ones left out. */
export function checkProfile(p: WidgetProfile | undefined): WidgetProfile {
  const out: WidgetProfile = {};
  for (const [field, check] of PROFILE_CHECKS) {
    const value = p?.[field];
    if (value !== undefined) out[field] = check(value);
  }
  return out;
}

/** Encrypted, or on this very computer. */
export function isSafeAddress({ protocol, hostname: host }: URL): boolean {
  const local = /^((.*\.)?localhost|127\.0\.0\.1)$/.test(host);
  return protocol === 'https:' || (protocol === 'http:' && local);
}

/** The origin of the API. A wrong address is the programmer's mistake: a TypeError. */
export function parseBaseUrl(url: string): string {
  // The shape first: `URL` alone would drop an empty user, query or fragment, a tab or a line
  // break without a word.
  if (typeof url !== 'string' || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(url)) {
    throw new TypeError('invalid_base_url');
  }
  const parsed = new URL(url);
  if (!isSafeAddress(parsed)) throw new TypeError('invalid_base_url');
  return parsed.origin;
}

export function isWidgetKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_PATTERN.test(value);
}

/** A token the server's bearer rule would read. Opaque otherwise. */
export function isToken(value: unknown): value is string {
  return typeof value === 'string' && value.length <= TOKEN_MAX_LENGTH && TOKEN_PATTERN.test(value);
}
