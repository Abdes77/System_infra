// The staff pages that look after customers (track TUI19), as ONE journey with one sign-in: the
// browser test and the accessibility scan of these pages at once, because every second counts in
// `pnpm test:e2e` and in `pnpm test:a11y`. Each page is a `test.step`; its states, refusals and
// roles are proven in `apps/admin/test`. The file stands alone: it seeds what it needs with
// `unique()` names or rows of its own, compares with those only, and takes them away again.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, STAFF, signInStaff } from '../admin/helpers';
import {
  closeCustomer,
  fullRun,
  ownTemplate,
  picture,
  planned,
  restoreStateOf,
  scanned,
  scannedOutside,
  startRolloutTicker,
  tabTo,
  typedAs,
  versionOf,
} from '../care-pages';
import {
  dayAgo,
  removeAlert,
  removeCatalogue,
  removeChangeSets,
  removeHealth,
  removeIsolationCheck,
  removeRestores,
  removeRollouts,
  removeSite,
  seedAlert,
  seedCatalogue,
  seedHealth,
  seedHeldSite,
  seedPaymentAlert,
  seedRestores,
  seedRunningRestore,
  setFeatureOverride,
  sitesAreOn,
  tenantIdOf,
  turnSitesOn,
} from '../db';
import { api, siteHost } from '../helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

/** The website of the journey. Its rows go in a hook, which runs also when the test ran out of time. */
let held: { subdomain: string; name: string } | null = null;
test.afterEach(async () => {
  const mine = held;
  held = null;
  if (!mine) return;
  await turnSitesOn();
  await setFeatureOverride(mine.subdomain, 'sites.core', false);
  await removeSite(mine.subdomain, mine.name, '');
});

/** A visitor reports the website at `front`, from the link in its footer to the thanks. */
async function reportSite(visitor: Page, front: string, text: string): Promise<void> {
  await visitor.goto(front);
  await visitor.getByRole('link', { name: 'Report this site' }).click();
  const title = visitor.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Report this website');
  await scannedOutside(visitor, 'site-report');
  await visitor.getByRole('radio', { name: 'It is a fraud' }).check();
  await visitor.getByLabel('Describe what you saw').fill(text);
  await visitor.getByRole('button', { name: 'Continue' }).click();
  await expect(title).toHaveText('Is this right?');
  // Pressed at once, the door asks once more; then it is sent.
  await expect(async () => {
    await visitor.getByRole('button', { name: 'Send the report' }).click();
    await expect(title).toHaveText(/^Thank you/, { timeout: 1_000 });
  }).toPass({ timeout: 15_000, intervals: [1_000] });
}

test('staff look after customers', async ({ page, browser }) => {
  test.setTimeout(120_000);
  /** What the journey wrote, taken away in the end whether it passed or not. */
  const undo: (() => Promise<void>)[] = [];
  // One "today" for what is written and what is looked for: the run may cross midnight (UTC).
  const now = Date.now();
  try {
    const acme = await tenantIdOf('acme');
    const alert = await seedAlert(acme);
    undo.push(() => removeAlert(alert));
    const payment = await seedPaymentAlert(acme);
    undo.push(() => removeAlert(payment));
    await test.step('sign in', () => signInStaff(page, 'owner'));

    const alerts = async () => {
      // The link of the alert's mail opens the alert.
      await page.goto(`http://${ADMIN}/alerts?id=${alert}`);
      const row = page.locator(`[data-alert="${alert}"]`);
      await expect(row.getByRole('button', { name: 'A tenant is in bad health' })).toBeFocused();
      await expect(row.getByRole('link')).toHaveAttribute('href', /^\/tenants\/.+\?tab=health$/);
      await row.getByRole('button', { name: 'Acknowledge' }).click();
      await expect(row.getByText('Acknowledged by you')).toBeVisible();

      await page.getByRole('button', { name: 'Run the isolation check now' }).click();
      const [ran] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/rpc/isolation/run')),
        page.getByRole('dialog').getByRole('button', { name: 'Run the check' }).click(),
      ]);
      expect(ran.status()).toBe(200);
      const check = (await ran.json()).json as { id: string };
      undo.push(() => removeIsolationCheck(check.id));
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.locator(`[data-check="${check.id}"]`)).toContainText('No defect');

      // A payment that only a person can settle is closed with a note.
      const paid = page.locator(`[data-alert="${payment}"]`);
      const opens = paid.getByRole('button', { name: 'A workspace pays for a subscription' });
      await opens.click();
      await paid.getByRole('button', { name: 'Close with a note' }).click();
      const ask = page.getByRole('dialog', { name: 'Close this alert?' });
      await expect(ask).toContainText('the subscription sub_e2e must say “Canceled”');
      const note = 'Cancelled, and refunded in_e2e in full.';
      await ask.getByLabel('What was done').fill(note);
      if (fullRun) await scanned(page, 'alerts-close');
      await picture(page, 'alerts-close');
      await ask.getByRole('button', { name: 'Close the alert' }).click();
      await expect(ask).toBeHidden();
      await expect(paid.locator('[data-slot="closed-by"]')).toHaveText('By you');
      await expect(paid.locator('[data-slot="close-note"]')).toContainText(note);
      await expect(opens).toBeFocused();
      await row.getByRole('button', { name: 'A tenant is in bad health' }).click();
      await expect(row.getByText('Acknowledged by you')).toBeVisible();

      await scanned(page, 'alerts');
      await picture(page, 'alerts');
    };

    // The template and the customer of the upgrade are made beside the first page.
    const making = test.step('a template and a customer', () => ownTemplate(page));
    undo.push(async () => {
      const made = await making.catch(() => null);
      if (made) await closeCustomer(page, made.tenantId);
    });
    const [own] = await Promise.all([making, test.step('alerts', alerts)]);
    // Loads beside the change sets, and has its id as soon as the upgrade in waves is made.
    const ticker = startRolloutTicker();
    undo.push(() => ticker.stop());

    // A visitor reports the customer's website beside the work on change sets; staff read it later.
    const website = `Workshop ${own.subdomain}`;
    const words = `They asked for my password at ${own.subdomain}`;
    held = { subdomain: own.subdomain, name: website };
    const outside = await browser.newContext();
    undo.push(() => outside.close());
    const visitor = await outside.newPage();
    const reporting = test.step('websites: a visitor reports one', async () => {
      await setFeatureOverride(own.subdomain, 'sites.core', true);
      const site = await seedHeldSite(own.subdomain, website);
      await reportSite(visitor, `http://${siteHost(site.address)}/`, words);
      return site;
    });
    // Handled from the start, and over before the website is taken away.
    const reported = reporting.then(
      () => undefined,
      () => undefined,
    );
    undo.push(() => reported);

    const change = `Priority of a repair ${own.subdomain.slice(-6)}`;
    await test.step('change set: made in its form', async () => {
      undo.push(() => removeChangeSets(change));
      await page.getByRole('link', { name: 'Upgrades', exact: true }).click();
      await page.getByRole('link', { name: 'Change sets', exact: true }).click();
      await page.getByRole('button', { name: 'New change set' }).first().click();
      const form = page.getByRole('dialog', { name: 'New change set' });
      await form.getByLabel('Name').fill(change);
      const field = {
        typeId: own.typeId,
        name: { en: 'Priority' },
        type: 'text',
        order: 10,
      };
      await form.getByLabel('Paste operations as JSON').fill(
        JSON.stringify([
          {
            op: 'add',
            object: { id: randomUUID(), kind: 'field', key: 'priority', body: field },
          },
        ]),
      );
      await form.getByRole('button', { name: 'Add pasted operations' }).click();
      await expect(form.getByText('Add the field “priority”')).toBeVisible();
      await form.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText(`Change set “${change}” was made.`)).toBeVisible();
    });

    await test.step('change set: in the list, previewed and applied', async () => {
      await page.getByRole('link', { name: 'All change sets' }).click();
      const row = page.locator('[data-change-set]').filter({ hasText: change });
      await expect(row).toContainText('1 operation');
      await scanned(page, 'change-sets');
      await picture(page, 'change-sets');

      await row.getByRole('link', { name: change }).click();
      await page.getByRole('checkbox', { name: `${own.template} (` }).click();
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      const preview = page.locator(`[data-preview="${own.templateId}"]`);
      await expect(preview).toContainText('Applied to version 1');
      await expect(preview).toContainText('Added: 1. Changed: 0. Removed: 0.');
      await scanned(page, 'change-set');
      await picture(page, 'change-set');

      await page.getByRole('button', { name: 'Apply to 1 template' }).click();
      const ask = page.getByRole('dialog', { name: `Apply “${change}”?` });
      await expect(ask.getByText(own.template)).toBeVisible();
      await ask.getByRole('button', { name: 'Publish new versions' }).click();
      await expect(page.locator(`[data-result="${own.templateId}"]`)).toContainText(
        'New version 2',
      );
      await expect(ask).toBeHidden();
    });

    const rolloutId = await test.step('waves: made with the keyboard alone', async () => {
      undo.push(() => removeRollouts(own.templateId));
      await tabTo(page, page.getByRole('link', { name: 'Start waves with version 2' }));
      await page.keyboard.press('Enter');
      const form = page.getByRole('dialog', { name: 'New upgrade in waves' });
      await expect(form.getByLabel('Template')).toHaveValue(own.templateId);
      await expect(form.getByLabel('Upgrade to')).toHaveValue('2');
      // From "Everybody on an older version", which is chosen, to the last choice of the group.
      await tabTo(page, form.getByRole('radio', { name: 'Everybody on an older version' }));
      await page.keyboard.press('ArrowUp');
      await expect(form.getByRole('radio', { name: 'Chosen customers' })).toBeChecked();
      await tabTo(page, form.getByLabel('Find a customer to take'));
      await page.keyboard.type(own.subdomain);
      await page.keyboard.press('Enter');
      const add = form.getByRole('button', { name: `Add ${own.customer}` });
      await expect(add).toBeVisible();
      await tabTo(page, add);
      await page.keyboard.press('Enter');
      await expect(form.getByRole('button', { name: `Remove ${own.customer}` })).toBeVisible();
      const minutes = form.getByLabel('Minutes to watch after each wave');
      await tabTo(page, minutes);
      await page.keyboard.type('0');
      await expect(minutes).toHaveValue('0');
      await scanned(page, 'waves-new');
      await form
        .getByText('Nothing changes at a customer before you start.')
        .scrollIntoViewIfNeeded();
      await picture(page, 'waves-new');

      await tabTo(page, form.getByRole('button', { name: 'Save' }));
      await page.keyboard.press('Enter');
      await page.waitForURL(/\/upgrades\/waves\/[0-9a-f-]{36}$/);
      await expect(page.locator('[data-slot="page-title"]')).toBeFocused();
      return new URL(page.url()).pathname.split('/').at(-1) as string;
    });

    // From here on the server's work runs from outside, first the planning.
    const ticked = ticker.run(rolloutId);
    // It ends before its upgrade is taken away, also after a failure on the way. Handled from the
    // start: a rejection that nobody waits for closes the browser before anything is taken away.
    const over = ticked.catch(() => undefined);
    undo.push(() => over);
    await test.step('waves: in the list while the server plans', async () => {
      const name = `${own.template}, version 2`;
      await page.getByRole('link', { name: 'All upgrades in waves' }).click();
      const row = page.locator(`[data-rollout="${rolloutId}"]`);
      await expect(row).toContainText('1 chosen customer');
      await scanned(page, 'waves');
      await picture(page, 'waves');
      // Work that fails is said at once and by its own words.
      await Promise.race([planned(page, rolloutId), ticked]);
      await row.getByRole('link', { name }).click();
      await expect(page.getByText('State: Ready to start')).toBeVisible();
    });

    await test.step('waves: started with the keyboard alone, one wave done', async () => {
      await tabTo(page, page.getByRole('button', { name: 'Start', exact: true }));
      await page.keyboard.press('Enter');
      const ask = page.getByRole('dialog', { name: 'Start this upgrade?' });
      await expect(ask).toContainText('1 customer gets this version.');
      await expect(ask.getByText(own.customer)).toBeVisible();
      await tabTo(page, ask.getByRole('button', { name: 'Start the waves' }));
      await page.keyboard.press('Enter');
      await expect(ask).toBeHidden();
      await expect(page.locator('[data-slot="wave-said"]')).toHaveText(
        `${own.template}, version 2 is started.`,
      );
      // The button that asked is gone, so the title has the focus, not nothing.
      await expect(page.locator('[data-slot="page-title"]')).toBeFocused();

      await ticked;
      expect(await versionOf(page, own)).toBe(2);
      // The page reads its state every 5 seconds; loaded again it shows the end at once.
      await page.reload();
      await expect(page.getByText('State: Done')).toBeVisible();
      await expect(page.locator('[data-count="applied"]')).toContainText('1');
      await expect(page.locator('[data-wave="1"]')).toContainText('Upgraded: 1, failed: 0');
      await expect(page.locator(`[data-target="${own.tenantId}"]`)).toContainText(own.customer);
      await scanned(page, 'wave');
      await picture(page, 'wave');
    });

    await test.step('waves: taken back', async () => {
      const part = page.locator('[data-slot="take-back"]');
      await part.getByRole('radio', { name: 'Everybody who has it' }).click();
      await part.getByRole('button', { name: 'Take back...' }).click();
      const ask = page.getByRole('dialog', { name: 'Take this upgrade back?' });
      await expect(ask.getByText(own.customer)).toBeVisible();
      if (fullRun) await scanned(page, 'wave-take-back');
      await picture(page, 'wave-take-back');
      await ask.getByRole('button', { name: 'Take back', exact: true }).click();
      await expect(page.locator('[data-slot="taking"]')).toContainText('Taken back: 1, refused: 0');
      await expect(page.locator('[data-count="rolled_back"]')).toContainText('1');
      await expect(ask).toBeHidden();
      await expect(page.locator('[data-slot="page-title"]')).toBeFocused();
      expect(await versionOf(page, own)).toBe(1);
    });

    await test.step('customers: from a figure to the customer', async () => {
      undo.push(() => removeHealth(own.tenantId));
      await seedHealth(own.tenantId, now);
      await page.getByRole('link', { name: 'Tenants', exact: true }).click();
      const figure = page.locator('[data-figure="bad"]').getByRole('link');
      await expect(figure).toContainText('Customers in trouble');
      await expect(page.locator('[data-tenant]').first()).toBeVisible();
      await scanned(page, 'tenants');
      await picture(page, 'tenants');

      await figure.click();
      await page.waitForURL(/\/tenants\?health=bad$/);
      await expect(page.getByLabel('Health', { exact: true })).toHaveValue('bad');
      const row = page.locator(`[data-tenant="${own.subdomain}"]`);
      await expect(row).toContainText('In trouble');
      await row.getByRole('link', { name: own.customer }).click();
      await expect(page.getByRole('heading', { level: 1, name: own.customer })).toBeVisible();
    });

    await test.step('health: 90 days', async () => {
      await page.getByRole('tab', { name: 'Health' }).click();
      await expect(page.locator('[data-reason="errors_high"]')).toContainText('412');
      // Two months ago: outside the 30 days that stand first.
      const older = page.locator(`rect[data-day="${dayAgo(60, now)}"]`);
      await expect(page.locator(`rect[data-day="${dayAgo(3, now)}"]`)).toHaveCount(3);
      await expect(older).toHaveCount(0);
      await page.getByRole('button', { name: 'Last 90 days' }).click();
      await expect(older).toHaveCount(3);
      expect(new URL(page.url()).searchParams.get('days')).toBe('90');
      await scanned(page, 'health');
      await picture(page, 'health');
    });

    const { email } = STAFF.owner;
    undo.push(() => setFeatureOverride(own.subdomain, 'tenant_restore', false));
    undo.push(() => removeRestores(own.tenantId));
    const runs = await seedRestores(own.tenantId, own.typeId, email);
    const stop = page.getByRole('button', { name: 'Stop allowing' });
    const said = page.locator('[data-slot="restore-said"]');
    const run = page.locator('[data-slot="restore-run"]');
    const state = page.locator('[data-slot="run-state"]');

    await test.step('restore: allowed, a preview asked for', async () => {
      await page.getByRole('tab', { name: 'Restore' }).click();
      await page.getByRole('button', { name: 'Allow restoring for this customer' }).click();
      const allow = page.getByRole('dialog', { name: 'Allow restoring?' });
      await expect(allow.getByText(own.customer)).toBeVisible();
      await allow.getByRole('button', { name: 'Allow restoring for this customer' }).click();
      await expect(said).toHaveText(`Restoring is now allowed for ${own.customer}.`);
      await expect(stop).toBeVisible();

      const moment = typedAs(new Date(`${dayAgo(3, now)}T10:30:00Z`));
      await page.getByLabel('Date', { exact: true }).fill(moment.date);
      await page.getByLabel('Time', { exact: true }).fill(moment.time);
      await page.getByLabel('Reason').fill('A wrong import');
      await page.getByRole('button', { name: 'Show what would change' }).click();
      const ask = page.getByRole('dialog', { name: 'Show what would change?' });
      await expect(ask).toContainText(`${dayAgo(3, now)} 10:30 UTC`);
      await ask.getByRole('button', { name: 'Show what would change' }).click();
      // The stack has no source for copies: the server's own refusal, at the moment.
      await expect(page.locator('#restore-at-error')).toHaveText(
        "No copy can be made at the moment. Nothing was changed. Try again later; if it stays so, tell the platform's operator.",
      );
      await expect(ask).toBeHidden();
    });

    await test.step('restore: a past run and its undo point', async () => {
      await page.locator(`[data-past="${runs.pastId}"]`).getByRole('link').click();
      await expect(run).toBeFocused();
      await page.getByRole('button', { name: 'Restore to this moment to undo it' }).click();
      const moment = typedAs(runs.undoAt);
      await expect(page.getByLabel('Date', { exact: true })).toHaveValue(moment.date);
      await expect(page.getByLabel('Time', { exact: true })).toHaveValue(moment.time);
      await expect(page.getByLabel('Date', { exact: true })).toBeFocused();
    });

    await test.step('restore: the report of a preview', async () => {
      await page.locator(`[data-past="${runs.previewId}"]`).getByRole('link').click();
      await expect(state).toHaveText('Finished');
      const report = page.locator('[data-slot="restore-report"]');
      await expect(report.locator(`[data-type="${own.typeId}"]`)).toContainText('Repairs');
      await expect(report.locator('[data-table="records"]')).toContainText(
        '12 rows made after this moment go.',
      );
      await expect(report.locator('[data-deleted="records"]')).toContainText('Repairs: 3');
      await expect(report.locator('[data-access="linksRevoked"]')).toContainText('2 public links');
      await scanned(page, 'restore');
      await picture(page, 'restore');
    });

    const running = await test.step('restore: started', async () => {
      const sent: unknown[] = [];
      let started = '';
      // The server itself takes what is chosen and stops for want of a copy. Only the second answer
      // comes from the test: with it stands the run that the worker would work on.
      await page.route('**/api/rpc/tenantRestore/start', async (route) => {
        sent.push(route.request().postDataJSON());
        if (sent.length === 1) return route.continue();
        started = await seedRunningRestore(own.tenantId, runs.previewId, email);
        await route.fulfill({ json: { json: { runId: started } } });
      });
      await page.getByRole('button', { name: 'Restore the customer...' }).click();
      const ask = page.getByRole('dialog', { name: 'Restore this customer?' });
      await expect(ask.getByText(own.customer)).toBeVisible();
      const confirm = ask.getByRole('button', { name: 'Restore the customer' });
      await expect(confirm).toBeDisabled();
      await ask.getByLabel(`Type the subdomain ${own.subdomain} to confirm`).fill(own.subdomain);
      await ask.getByRole('checkbox', { name: 'Give removed people their access back' }).click();
      await ask.getByRole('checkbox', { name: 'I have read whose access changes' }).click();
      await expect(ask.locator('[data-access="membersRestored"]')).toBeVisible();
      // Without an answer about what was deleted nothing is sent.
      const stay = ask.getByRole('radio', { name: 'They stay deleted' });
      await confirm.click();
      await expect(stay).toBeFocused();
      await expect(ask).toContainText('Choose one of the two.');
      expect(sent).toEqual([]);
      await stay.check();
      await ask.getByRole('checkbox', { name: 'I have read that 1 file' }).click();
      await scanned(page, 'restore-start');
      await picture(page, 'restore-start');
      await confirm.click();
      await expect(ask.locator('[data-slot="start-preview"]')).toContainText(
        'No copy can be made at the moment.',
      );
      await confirm.click();
      await expect(said).toHaveText(
        `The restore of ${own.customer} was asked for. How far it is stands below.`,
      );
      await expect(ask).toBeHidden();
      const body = {
        previewRunId: runs.previewId,
        confirmSubdomain: own.subdomain,
        restoreRemovedAccess: true,
        confirmAccessChanges: true,
        keepDeleted: 'all',
        confirmDeleted: true,
      };
      expect(sent).toEqual([{ json: body }, { json: body }]);
      expect(new URL(page.url()).searchParams.get('run')).toBe(started);
      return started;
    });

    await test.step('restore: under way over a reload, cancelled', async () => {
      await page.reload();
      await expect(state).toHaveText('Preparing the data');
      await expect(page.locator('[data-phase="staging"]')).toHaveAttribute('data-state', 'current');
      // While it is open restoring cannot be switched off.
      await expect(page.locator('[data-slot="guard"]')).toContainText('is not finished');
      await expect(stop).toHaveCount(0);
      await scanned(page, 'restore-run');
      await picture(page, 'restore-run');

      await page.getByRole('button', { name: 'Cancel the run' }).click();
      const ask = page.getByRole('dialog', { name: 'Cancel this restore?' });
      await expect(ask.getByText(own.customer)).toBeVisible();
      await ask.getByRole('button', { name: 'Cancel it now' }).click();
      await expect(state).toHaveText('Cancelled');
      expect(await restoreStateOf(page, running)).toBe('cancelled');
    });

    await test.step('restore: switched off again', async () => {
      await stop.click();
      const ask = page.getByRole('dialog', { name: 'Stop allowing restoring?' });
      await expect(ask.getByText(own.customer)).toBeVisible();
      await ask.getByRole('button', { name: 'Stop allowing' }).click();
      await expect(said).toHaveText(`Restoring is now switched off for ${own.customer}.`);
      await expect(page.getByText('Restoring is switched off', { exact: true })).toBeVisible();
    });

    await test.step('catalogue: a release, a change and a removed business', async () => {
      const made = await seedCatalogue(STAFF.owner.email);
      undo.push(() => removeCatalogue(made));
      await page.getByRole('link', { name: 'Business catalogue' }).click();
      // Nothing is put into use here: it would hold for every customer of the stack.
      const release = page.locator(`[data-release="${made.release}"]`);
      await expect(release).toContainText('5,745,900');
      await expect(release.locator('[data-country="NL"]')).toContainText('Not counted');
      await expect(
        release.getByRole('button', { name: `Put into use: ${made.release}` }),
      ).toBeVisible();
      const gone = page.locator(`[data-release="${made.gone}"]`);
      await expect(gone).toContainText('Its files are gone.');
      await expect(gone.getByRole('button')).toHaveCount(0);
      await scanned(page, 'catalogue');
      await picture(page, 'catalogue');

      await page.getByRole('link', { name: 'Changes', exact: true }).click();
      const change = page.locator(`[data-change="${made.changeId}"]`);
      await expect(change).toContainText(made.gone);
      await expect(change).toContainText('By you');
      await expect(page.locator(`[data-change="${made.removalChangeId}"]`)).toContainText(
        `Place id ${made.placeId}`,
      );

      await page.getByRole('link', { name: 'Removed businesses' }).click();
      const removal = page.locator(`[data-removal="${made.removalId}"]`);
      await expect(removal).toContainText(made.placeId);
      await expect(
        removal.getByRole('button', { name: `Put back: ${made.placeId}` }),
      ).toBeVisible();
    });
    const site = await reporting;
    const host = siteHost(site.address);
    const done = page.locator('[data-slot="told-done"]');
    const head = page.locator('[data-slot="site-head"]');
    const row = page.locator(`[data-site="${site.siteId}"]`);
    const details = `Details of ${site.address}`;
    const why = 'Looked at by the browser test';

    await test.step('websites: found by its address, and its report read', async () => {
      await page.getByRole('link', { name: 'Websites', exact: true }).click();
      await expect(page).toHaveURL(/\/sites(?:\?|$)/);
      await page.getByLabel('Address', { exact: true }).fill(`http://${site.address}/contact`);
      await page.getByRole('button', { name: 'Find', exact: true }).click();
      await expect(page.locator('[data-site]')).toHaveCount(1);
      await expect(row).toContainText('Online');
      await expect(row).toContainText('Yes: a version looks suspicious');
      await page.getByRole('link', { name: 'Reports', exact: true }).click();
      const report = page.locator('[data-report]').filter({ hasText: words });
      await expect(report).toContainText('Deceives visitors');
      await report.getByRole('link', { name: details }).click();
      await expect(head).toContainText('Online');
    });

    await test.step('websites: stopped', async () => {
      expect((await api(host, '/')).status).toBe(200);
      await page.getByRole('button', { name: 'Stop the website' }).click();
      const ask = page.getByRole('dialog', { name: 'Stop this website?' });
      await ask.getByLabel('Reason the company is told').selectOption('fraud');
      await ask.getByRole('textbox', { name: 'Reason', exact: true }).fill(why);
      await ask.getByRole('button', { name: 'Stop', exact: true }).click();
      await expect(done).toContainText('The website is stopped.');
      await expect(head).toContainText('Stopped by staff');
    });
    // Its kept time runs out while the next pages are read: nobody waits for it alone.
    const gone = expect
      .poll(async () => (await api(host, '/')).status, {
        message: 'the stop takes the website off the web',
        timeout: 25_000,
        intervals: [250],
      })
      .toBe(404);
    // Handled from the start, and over before the website is taken away.
    const over404 = gone.catch(() => undefined);
    undo.push(() => over404);

    await test.step('websites: the held version is read as text and cleared', async () => {
      const version = page.locator('[data-version]');
      await version.getByRole('button', { name: 'Look at it' }).click();
      const drawer = page.getByRole('dialog', { name: 'Version 2', exact: true });
      await expect(drawer).toContainText(site.says);
      await expect(drawer.getByText(site.link, { exact: true })).toBeVisible();
      await expect(drawer.locator('a, img, iframe')).toHaveCount(0);
      await scanned(page, 'site-look');
      await drawer.getByRole('button', { name: 'Clear this version' }).click();
      const ask = page.getByRole('dialog', { name: 'Clear version 2?' });
      await ask.getByRole('textbox', { name: 'Reason', exact: true }).fill(why);
      await ask.getByRole('button', { name: 'Clear', exact: true }).click();
      await expect(drawer).toBeHidden();
      await expect(done).toContainText('Version 2 was cleared.');
      await expect(version).toHaveCount(0);
      await scanned(page, 'site');
      await picture(page, 'site');
    });

    await test.step('websites: the reports and the list', async () => {
      await page.getByRole('link', { name: 'All websites' }).click();
      await page.getByRole('link', { name: 'Reports', exact: true }).click();
      await expect(page.locator('[data-report]').filter({ hasText: words })).toBeVisible();
      await scanned(page, 'sites-reports');
      await picture(page, 'sites-reports');
      await page
        .getByRole('navigation', { name: 'Parts of the websites' })
        .getByRole('link', { name: 'Websites' })
        .click();
      // The worker of the stack has copied the stop and the clearing into the list.
      await expect(row).toContainText('Stopped by staff');
      await expect(row.locator('[data-waits]')).toHaveText('No');
      await scanned(page, 'sites');
      await picture(page, 'sites');
    });

    await test.step('websites: gone for the visitor, and the stop ended', async () => {
      await gone;
      const answer = await visitor.goto(`http://${host}/`);
      expect(answer?.status()).toBe(404);
      await row.getByRole('link', { name: details }).click();
      await page.getByRole('button', { name: 'End the stop' }).click();
      const ask = page.getByRole('dialog', { name: 'End the stop of this website?' });
      await ask.getByRole('textbox', { name: 'Reason', exact: true }).fill(why);
      await ask.getByRole('button', { name: 'End the stop' }).click();
      await expect(done).toContainText('The company puts the website online itself.');
      await expect(head).toContainText('Paused');
    });

    await test.step('websites: all switched off, and on again', async () => {
      await page.getByRole('link', { name: 'All websites' }).click();
      const strip = page.locator('[data-slot="switch-strip"]');
      for (const [press, sure, says, on] of [
        [
          'Switch all websites off',
          'Switch all off',
          'ALL websites of ALL companies are off',
          false,
        ],
        ['Switch all websites on', 'Switch all on', 'The switch for all websites is on', true],
      ] as const) {
        await strip.getByRole('button', { name: press }).click();
        const ask = page.getByRole('dialog');
        await ask.getByRole('textbox', { name: 'Reason', exact: true }).fill(why);
        await ask.getByRole('button', { name: sure }).click();
        await expect(ask).toBeHidden();
        await expect(strip).toContainText(says);
        expect(await sitesAreOn()).toBe(on);
      }
    });
  } finally {
    // Each by itself: one that fails is said, keeps none of the others and hides no earlier error.
    for (const step of undo.reverse()) {
      await step().catch((error) => expect.soft(error, 'taken away again').toBeUndefined());
    }
  }
});
