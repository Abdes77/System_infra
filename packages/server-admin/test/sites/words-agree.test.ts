// The lists that several packages keep of one thing on websites say the same (TWS12S11): the reasons of
// a report, the codes of a stop, the states and the refusals, each with words in the console and, for
// what the company is told, in the notifications. Compared here because no package may import all of them.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  siteReportReasonSchema,
  siteStatusSchema,
  siteStopCodeSchema,
} from '../../../api-contract-admin/src/sites.ts';
import { hasNotificationText } from '../../../server/src/notifications/text.ts';
import { REPORT_REASONS } from '../../../server/src/sites/report-page.tsx';
import { alertText } from '../../src/fleet/text.ts';

type Words = Record<string, Record<string, unknown>>;
const words: Words = JSON.parse(
  readFileSync(new URL('../../../i18n/locales/en.json', import.meta.url), 'utf8'),
).admin.sites;
const keys = (part: string): string[] => Object.keys(words[part] ?? {});
const source = (path: string): string =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

it('the reasons of a report: the page of the visitor, the contract and the console', () => {
  expect(siteReportReasonSchema.options).toEqual(REPORT_REASONS);
  expect(keys('reportReason')).toEqual(REPORT_REASONS);
});

it('the codes of a stop: the contract, the console and what the company is told', () => {
  const codes = siteStopCodeSchema.options;
  expect(keys('stopCode')).toEqual(codes);
  for (const code of codes)
    expect(hasNotificationText(`site.stopped.reason.${code}`), code).toBe(true);
});

it('the states of a website: the contract and the console', () => {
  expect(keys('status')).toEqual(siteStatusSchema.options);
});

it('every refusal that the contract names has words in the console', () => {
  const contract = source('api-contract-admin/src/sites.ts');
  const named = [...contract.matchAll(/`([a-z]+(?:_[a-z]+)+|stale)`/g)].map(([, code]) => code);
  // Those of a field: of the reason, which has words of its own, and of what no person types.
  const ofField = /^(too_(short|long)|invalid_(id|hostname|cursor))$/;
  const missing = named.filter(
    (code = '') => !ofField.test(code) && !keys('conflict').includes(code),
  );
  expect(named).toContain('not_the_owner');
  expect(missing).toEqual([]);
});

it('an alert names what staff press as the console calls it', () => {
  const act = (words.act ?? {}) as Record<string, Record<string, string>>;
  const shown = (words.reports?.shown ?? {}) as Record<string, string>;
  const told = (code: string): string => alertText(code, {}).body;
  expect(told('sites_main_domain')).toContain(`"${act.mainOff?.button}"`);
  expect(told('sites_reported')).toContain(`as ${shown.done?.toLowerCase()}`);
});
