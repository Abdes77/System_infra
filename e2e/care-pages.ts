// How the browser tests of the pages that look after customers read a state (autobuild/SPEC.md of
// track TUI19, section 8): `scanned` runs the accessibility scans of a named state inside a
// `test.step`, whose name the gates look for in Playwright's record, and `picture` keeps what the
// owner is shown.
//   CARE_FULL=1      every state in all four combinations of width and language too
//   CARE_PICTURES=1  writes the pictures into docs/pictures/TUI19
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { ADMIN } from './admin/helpers';
import { pinToTemplate } from './db';
import { api, unique } from './helpers';
import { scanEverywhere, scanOpen, scanTwice } from './plan-pages';

const FULL = process.env.CARE_FULL === '1';
const PICTURES = process.env.CARE_PICTURES === '1';

/** A run that reads more than the suites do. It only adds steps, it leaves none out. */
export const fullRun = FULL || PICTURES;

/**
 * The states that the suites too read in all four combinations, as many as the seconds of section 8
 * allow; each costs about 1.7 s more than two readings. None since the catalogue of businesses came
 * into the journey: `CARE_FULL=1` reads every state in all four.
 */
export const fourTimes: ReadonlySet<string> = new Set<string>();

/** Reads the state `name` as it stands, twice or four times; an open dialog stays open. */
export async function scanned(page: Page, name: string): Promise<void> {
  await test.step(`scan: ${name}`, async () => {
    if (fourTimes.has(name)) await scanEverywhere(page, name);
    else if ((await page.getByRole('dialog').count()) > 0) await scanOpen(page, name);
    else await scanTwice(page, name);
  });
  if (FULL) await test.step(`scan: ${name}-full`, () => scanEverywhere(page, `${name}-full`));
}

const DIR = join(import.meta.dirname, '..', 'docs', 'pictures', 'TUI19');
const DESKTOP = { width: 1600, height: 1000 };
const PHONE = { width: 390, height: 844 };

/** Keeps the page as it stands, at desktop and phone width; only with `CARE_PICTURES=1`. */
export async function picture(page: Page, name: string): Promise<void> {
  if (!PICTURES) return;
  await test.step(`picture: ${name}`, async () => {
    mkdirSync(DIR, { recursive: true });
    for (const [form, size] of [
      ['desktop', DESKTOP],
      ['phone', PHONE],
    ] as const) {
      await page.setViewportSize(size);
      // The frame of the console changes its form with the width; the title stands in both. By its
      // slot: behind an open dialog it has no role.
      await expect(page.locator('[data-slot="page-title"]')).toBeVisible();
      // The whole page: the window as high as it, because what is fixed to the window (the menu)
      // would end in the middle. An open dialog is shown in its window, as people see it.
      if ((await page.getByRole('dialog').count()) === 0) {
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ ...size, height: Math.max(size.height, height) });
      }
      await page.screenshot({
        path: join(DIR, `${name}-${form}.jpg`),
        type: 'jpeg',
        quality: 70,
        animations: 'disabled',
      });
    }
    await page.setViewportSize(DESKTOP);
  });
}

/** Calls the staff API from Node as whoever is signed in on `page`, whatever the page does then. */
async function staffCall(page: Page, procedure: string, input: unknown) {
  const cookies = await page.context().cookies(`http://${ADMIN}`);
  const res = await api(ADMIN, `/api/rpc/${procedure.split('.').join('/')}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
    },
    body: JSON.stringify({ json: input }),
  });
  const text = await res.text();
  expect(res.status, `${procedure}: ${text}`).toBe(200);
  return JSON.parse(text).json;
}

/** A template of the test's own in version 1, with one record type, and one customer on it. */
export interface OwnTemplate {
  templateId: string;
  template: string;
  /** The record type that a change set can give a field. */
  typeId: string;
  tenantId: string;
  customer: string;
  subdomain: string;
}

/** Makes an `OwnTemplate` through the staff API; it can run beside the first page of a journey. */
export async function ownTemplate(page: Page): Promise<OwnTemplate> {
  const key = unique('care').replace('-', '_');
  const template = `Workshop ${key.slice(-6)}`;
  const subdomain = unique('care');
  const customer = `Miller Garage ${subdomain.slice(-6)}`;
  const typeId = randomUUID();
  const [{ id: templateId }, { id: tenantId }] = await Promise.all([
    staffCall(page, 'templates.create', { key, name: template }),
    staffCall(page, 'tenants.create', {
      name: customer,
      subdomain,
      ownerEmail: `${unique('owner')}@example.test`,
      planKey: 'standard',
    }),
  ]);
  try {
    const names = { name: { en: 'Repair' }, pluralName: { en: 'Repairs' } };
    const object = {
      id: typeId,
      kind: 'record_type',
      key: 'repair',
      body: { ...names, storage: 'json' },
    };
    await staffCall(page, 'templates.draftApply', {
      templateId,
      draftRev: 0,
      ops: [{ op: 'add', object }],
    });
    await staffCall(page, 'templates.publish', { templateId });
    await pinToTemplate(tenantId, templateId, 1);
  } catch (error) {
    await closeCustomer(page, tenantId);
    throw error;
  }
  return { templateId, template, typeId, tenantId, customer, subdomain };
}

/** The version of its template that the customer of `own` has now. */
export async function versionOf(page: Page, own: OwnTemplate): Promise<number | undefined> {
  const { config } = await staffCall(page, 'tenants.get', { tenantId: own.tenantId });
  const pins: { templateId: string; version: number }[] = config.pins;
  return pins.find((pin) => pin.templateId === own.templateId)?.version;
}

/** The state of a restore run, as the server holds it. */
export async function restoreStateOf(page: Page, runId: string): Promise<string> {
  return (await staffCall(page, 'tenantRestore.get', { runId })).state;
}

/** A moment as the fields for a date and a time show it, in the zone that the browser runs in. */
export function typedAs(moment: Date): { date: string; time: string } {
  const two = (n: number) => String(n).padStart(2, '0');
  const seconds = moment.getSeconds();
  return {
    date: `${moment.getFullYear()}-${two(moment.getMonth() + 1)}-${two(moment.getDate())}`,
    time: `${two(moment.getHours())}:${two(moment.getMinutes())}${seconds ? `:${two(seconds)}` : ''}`,
  };
}

/** Closes a customer that a test made. */
export async function closeCustomer(page: Page, tenantId: string): Promise<void> {
  await staffCall(page, 'tenants.close', { tenantId });
}

const TICK = join(import.meta.dirname, '..', 'tools', 'e2e', 'rollout-tick.ts');

/** The server's work on one upgrade in waves, until it is over; the browser's stack does none. */
export async function tickRollout(rolloutId: string): Promise<void> {
  await promisify(execFile)(process.execPath, ['--import', 'tsx', TICK, rolloutId]);
}

/** Waits until the server has planned an upgrade in waves, without waiting for a page to read it. */
export async function planned(page: Page, rolloutId: string): Promise<void> {
  const state = async () => (await staffCall(page, 'rollouts.get', { rolloutId })).state;
  await expect.poll(state, { intervals: [100], timeout: 20_000 }).toBe('ready');
}

/** Presses Tab until `target` has the focus: it can be reached without a mouse. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  const focused = () => target.evaluate((el) => el === document.activeElement);
  for (let pressed = 0; pressed < 80; pressed++) {
    if (await focused()) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'reached with the Tab key').toBeFocused();
}
