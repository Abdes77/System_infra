// How the browser tests of the pages that look after customers read a state (autobuild/SPEC.md of
// track TUI19, section 8): `scanned` runs the accessibility scans of a named state inside a
// `test.step`, whose name the gates look for in Playwright's record, and `picture` keeps what the
// owner is shown.
//   CARE_FULL=1      every state in all four combinations of width and language too
//   CARE_PICTURES=1  writes the pictures into docs/pictures/TUI19
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { atRest, findings, placesOf } from './a11y/scan';
import { ADMIN } from './admin/helpers';
import { pinToTemplate } from './db';
import { api, bodyOf, unique, untilAnswered } from './helpers';
import { scanEverywhere, scanOpen, scanTwice, sizePhone } from './plan-pages';

const FULL = process.env.CARE_FULL === '1';
const PICTURES = process.env.CARE_PICTURES === '1';

/** A run that reads more than the suites do. It only adds steps, it leaves none out. */
export const fullRun = FULL || PICTURES;

/**
 * The states that the suites too read in all four combinations, as many as the seconds of section 8
 * allow. Of the staff journey none since the catalogue of businesses came into it; `CARE_FULL=1`
 * reads every state in all four.
 */
export const fourTimes: ReadonlySet<string> = new Set(['workspace-note', 'workspace-sign-in']);

/** How long `scan` of a11y/scan.ts waits before each reading, whatever the page does. */
const FIXED_WAIT = 500;
/** An animation, a font or a language that is not there after this time is a failure of its own. */
const GIVE_UP = 10_000;
/** So long nothing changes before a page counts as still: two frames alone can pass in 5 ms. */
const QUIET = 50;

/**
 * Waits until the page stands still, which `scan` gives a fixed half second: `QUIET` and two
 * frames in which nothing in the document changed, every finite animation and transition over,
 * the pictures and the fonts loaded, and the language that is chosen in place. Asked again until
 * all of it holds at once, because the end of one movement can begin the next. An endless
 * animation (a spinner, a skeleton) has no end to wait for, and it says that something is still
 * loading: while one runs, or the document keeps changing, the wait is as long as that of `scan`.
 */
async function standsStill(page: Page): Promise<void> {
  const missing = await page.evaluate(
    async ({ fixed, giveUp, quiet }) => {
      const began = performance.now();
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      // One that is paused stands still, and one that is over may still hold its last frame.
      const moves = (one: Animation) => one.pending || one.playState === 'running';
      let changed = false;
      const changes = new MutationObserver(() => {
        changed = true;
      });
      changes.observe(document, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
      const finite = () =>
        document
          .getAnimations()
          .filter((one) => moves(one) && one.effect?.getComputedTiming().endTime !== Infinity);
      const notInPlace = () => {
        const { lang } = document.documentElement;
        const languages = [...document.querySelectorAll('select')].filter((select) =>
          [...select.options].some((option) => option.value === 'ar-XB'),
        );
        if (languages.some((select) => select.value !== lang)) return 'the chosen language';
        if (document.fonts.status !== 'loaded') return 'a font';
        return [...document.images].every((img) => img.complete) ? '' : 'a picture';
      };
      try {
        for (;;) {
          changed = false;
          await frame();
          await frame();
          if (finite().length === 0) await pause(quiet);
          const last = finite();
          const waited = performance.now() - began;
          const missing = last.length > 0 ? 'the end of an animation' : notInPlace();
          const restless = changed || document.getAnimations().some(moves);
          if (missing && waited > giveUp) return missing;
          if (last.length > 0) {
            const over = Promise.allSettled(last.map((one) => one.finished));
            await Promise.race([over, pause(giveUp - waited)]);
          } else if (!missing && (waited >= fixed || !restless)) return '';
        }
      } finally {
        changes.disconnect();
      }
    },
    { fixed: FIXED_WAIT, giveUp: GIVE_UP, quiet: QUIET },
  );
  expect(missing, 'what the page still waited for').toBe('');
}

/**
 * What `findings` of a11y/scan.ts finds, in less time. That one brings the results of axe together
 * in a second, empty page, for the sake of frames from other sites. A page without frames needs
 * none: the same rules run on all of it in one go. A page with a frame, and one on which something
 * failed, is read by `findings` itself, whose words are the ones that are shown.
 */
async function findingsOf(page: Page): Promise<string[]> {
  if (page.frames().length > 1) return findings(page);
  const { violations } = await new AxeBuilder({ page }).setLegacyMode().analyze();
  const failing = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  if (failing.length === 0) return [];
  const said = await findings(page);
  return said.length > 0 ? said : failing.map((v) => `[${v.impact}] ${v.id}: ${v.help}`);
}

/**
 * `scan` of a11y/scan.ts, as strict and as soft, with the wait for a page that stands still in
 * place of its least time: a page that goes on loading fails, and every open window and every
 * switch's knob has to be in its place.
 */
async function read(page: Page, label: string): Promise<void> {
  await standsStill(page);
  await atRest(page, { leastMs: 0 });
  const { windows, switches, misses } = await placesOf(page);
  if (windows + switches > 0) {
    const description = `${label}: ${windows} windows, ${switches} switches`;
    test.info().annotations.push({ type: 'places', description });
  }
  expect.soft(misses, `${label}: off their place\n${misses.join('\n')}`).toEqual([]);
  const found = await findingsOf(page);
  expect.soft(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
}

/** Reads the state `name` as it stands, twice or four times; an open dialog stays open. */
export async function scanned(page: Page, name: string): Promise<void> {
  await test.step(`scan: ${name}`, async () => {
    if (fourTimes.has(name)) await scanEverywhere(page, name, read);
    else if ((await page.getByRole('dialog').count()) > 0) await scanOpen(page, name, read);
    else await scanTwice(page, name, read);
  });
  if (FULL) await test.step(`scan: ${name}-full`, () => scanEverywhere(page, `${name}-full`, read));
}

/**
 * `scanned` for a page outside the console, which has no switch for the language: read twice in its
 * own, at desktop and at phone width.
 */
export async function scannedOutside(page: Page, name: string): Promise<void> {
  await test.step(`scan: ${name}`, async () => {
    await page.setViewportSize(DESKTOP);
    await read(page, `${name} (desktop)`);
    await page.setViewportSize(PHONE);
    await read(page, `${name} (phone)`);
    await sizePhone(page, name);
  });
}

const DIR = join(import.meta.dirname, '..', 'docs', 'pictures', 'TUI19');
const DESKTOP = { width: 1600, height: 1000 };
const PHONE = { width: 390, height: 844 };

/**
 * Keeps the page as it stands, at desktop and phone width; only with `CARE_PICTURES=1`. `shown` is
 * what stands on the page at both widths: the title, which every page of the console has.
 */
export async function picture(
  page: Page,
  name: string,
  // By its slot: behind an open dialog it has no role.
  shown: Locator = page.locator('[data-slot="page-title"]'),
): Promise<void> {
  if (!PICTURES) return;
  await test.step(`picture: ${name}`, async () => {
    mkdirSync(DIR, { recursive: true });
    for (const [form, size] of [
      ['desktop', DESKTOP],
      ['phone', PHONE],
    ] as const) {
      await page.setViewportSize(size);
      // The frame of the app changes its form with the width; this stands in both.
      await expect(shown).toBeVisible();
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
  const { status, body } = await untilAnswered(async (headers) => {
    const res = await api(ADMIN, `/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    });
    return { status: res.status, body: await bodyOf(res) };
  });
  expect(status, `${procedure}: ${JSON.stringify(body)}`).toBe(200);
  return body.json;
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

/** A customer of the test's own on the newest CRM template, and the address of its administrator. */
export interface OwnCustomer {
  tenantId: string;
  customer: string;
  subdomain: string;
  owner: string;
}

/** Makes an `OwnCustomer` through the staff API, as whoever is signed in on `page`. */
export async function ownCustomer(page: Page): Promise<OwnCustomer> {
  const subdomain = unique('work');
  const customer = `Miller Garage ${subdomain.slice(-6)}`;
  const owner = `${unique('owner')}@example.test`;
  const input = { name: customer, subdomain, ownerEmail: owner, planKey: 'standard' };
  const { id: tenantId } = await staffCall(page, 'tenants.create', input);
  return { tenantId, customer, subdomain, owner };
}

const WORKSPACE = join(import.meta.dirname, '..', 'tools', 'dev', 'workspace.mjs');

/** The staff workspace app and its API, in processes of their own. */
export interface WorkspaceApp {
  /** Resolves when both answer; rejects with the words of the processes when they end before. */
  ready: Promise<void>;
  /** Stops both and waits until they are gone. Can be called again. */
  stop: () => Promise<void>;
}

/** Starts the staff workspace app at the address `host`, for the customer at `tenantHost`. */
export function startWorkspaceApp(host: string, tenantHost: string): WorkspaceApp {
  const child = spawn(process.execPath, [WORKSPACE, '--target', 'e2e'], {
    env: { ...process.env, WORKSPACE_HOST: host, WORKSPACE_TENANT_HOST: tenantHost },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  const gone = new Promise<void>((resolve) => {
    child.once('close', () => resolve());
    child.once('error', () => resolve());
  });
  const ready = new Promise<void>((resolve, reject) => {
    const hear = (chunk: Buffer) => {
      said += chunk;
      if (said.includes('dev:workspace ready')) resolve();
    };
    child.stdout.on('data', hear);
    child.stderr.on('data', hear);
    child.once('error', reject);
    void gone.then(() => reject(new Error(`the staff workspace app ended:\n${said.slice(-3000)}`)));
  });
  // Handled from the start: a rejection that nobody waits for closes the browser.
  ready.catch(() => undefined);
  return {
    ready,
    stop: async () => {
      child.kill('SIGTERM');
      await gone;
    },
  };
}

const TICK = join(import.meta.dirname, '..', 'tools', 'e2e', 'rollout-tick.ts');

/** The server's work on one upgrade in waves, in a process of its own that waits for its id. */
export interface RolloutTicker {
  /** Works on this upgrade until it is over; rejects with the words of the process if it fails. */
  run: (rolloutId: string) => Promise<void>;
  /** Ends a process that never got an id, and waits for one that did. Never rejects. */
  stop: () => Promise<void>;
}

/**
 * Starts what works on an upgrade in waves; the browser's stack does no such work. The process
 * needs some seconds to load, so it is started before the upgrade is made.
 */
export function startRolloutTicker(): RolloutTicker {
  const ended = promisify(execFile)(process.execPath, ['--import', 'tsx', TICK, '-']);
  // Handled from the start: a rejection that nobody waits for closes the browser.
  const over = ended.then(
    () => undefined,
    () => undefined,
  );
  const input = ended.child.stdin;
  // A process that is gone cannot be written to; why it is gone is what `ended` says.
  input?.on('error', () => undefined);
  return {
    run: async (rolloutId) => {
      input?.end(rolloutId);
      await ended;
    },
    stop: async () => {
      input?.end();
      await over;
    },
  };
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
