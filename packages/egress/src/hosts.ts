// Host names of the gate: one normal form (lower-case ASCII/punycode, no trailing dot) and the
// two pattern forms of a policy and the block list (docs/design/part-08.md section 4.1).
import { domainToASCII } from 'node:url';

const LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/;

/** Lower-case ASCII (punycode) form with one trailing dot removed; '' when not a host name. */
export function normalizeHost(host: string): string {
  if (typeof host !== 'string') return '';
  const ascii = domainToASCII(host.trim().toLowerCase());
  return ascii.endsWith('.') ? ascii.slice(0, -1) : ascii;
}

/** True when `host` (already normalized) is a well-formed host name. */
export function isHostName(host: string): boolean {
  if (host === '' || host.length > 253) return false;
  return host.split('.').every((label) => LABEL.test(label));
}

/** Normalizes a pattern: 'api.example.com' or '*.example.com'; '' when not a valid pattern. */
export function normalizePattern(pattern: string): string {
  if (typeof pattern !== 'string') return '';
  const p = pattern.trim();
  const wild = p.startsWith('*.');
  const host = normalizeHost(wild ? p.slice(2) : p);
  if (!isHostName(host)) return '';
  return wild ? `*.${host}` : host;
}

/**
 * `api.example.com` matches that host only; `*.example.com` matches one label or more below
 * example.com, never example.com itself. Both sides are compared in their normal form.
 */
export function hostMatches(host: string, pattern: string): boolean {
  const h = normalizeHost(host);
  const p = normalizePattern(pattern);
  if (!isHostName(h) || p === '') return false;
  if (p.startsWith('*.')) {
    const suffix = p.slice(1);
    return h.length > suffix.length && h.endsWith(suffix);
  }
  return h === p;
}
