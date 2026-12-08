// Accessibility scans of the screens of the role apps and the upgrade review (step T04S18; later
// steps add their screens to this file): the review of one tenant's upgrade, with units on it,
// in the default language and in the test language.
import { expect, test } from '@playwright/test';
import { ADMIN, signInStaff } from '../admin/helpers';
import { apiSignIn, call, unique } from '../helpers';
import { scanBoth } from './scan';

test.use({ viewport: { width: 1600, height: 1000 } });

type Node = { id: string; type: string; settings?: Record<string, unknown>; children?: Node[] };
type PageObject = { id: string; kind: string; key: string; body: { root: Node } };

const withText = (n: Node, en: string): Node => ({
  ...n,
  settings: { ...n.settings, text: { en } },
});

test('upgrade review with units', async ({ page }) => {
  test.setTimeout(150_000);
  await signInStaff(page, 'owner');
  const suffix = unique('ra')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const subdomain = unique('a11yrev');
  const email = `${unique('owner')}@example.test`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: email,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const templateId: string = (await call(page, ADMIN, 'templates.list')).data.templates.find(
    (t: { key: string }) => t.key === 'crm',
  ).id;

  // The tenant changes the top text of the dashboard; the template changes it too, with a text
  // long enough to be folded, and the review has a unit with three values.
  const owner = await apiSignIn(email, `${subdomain}.localhost:3000`);
  const start = (await owner.call('builder.draftGet')).data;
  const objects: PageObject[] = start.layers.flatMap(
    (l: { doc: { objects: PageObject[] } }) => l.doc.objects,
  );
  const dashboard = objects.find((o) => o.kind === 'page' && o.key === 'dashboard') as PageObject;
  const applied = await owner.call('builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [
      {
        op: 'update',
        id: dashboard.id,
        body: { ...dashboard.body, root: withText(dashboard.body.root, `Ours ${suffix}`) },
      },
    ],
  });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const published = await owner.call('builder.publish', {
    baseVersion: start.draft.baseVersion,
    expectedRev: applied.data.rev,
  });
  expect(published.status, JSON.stringify(published.data)).toBe(200);
  const draft = (await call(page, ADMIN, 'templates.draftGet', { templateId })).data;
  const tpl = (draft.doc.objects as PageObject[]).find(
    (o) => o.kind === 'page' && o.key === 'dashboard',
  ) as PageObject;
  const edited = await call(page, ADMIN, 'templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [
      {
        op: 'update',
        id: tpl.id,
        body: {
          ...tpl.body,
          root: withText(tpl.body.root, `Theirs ${suffix} ${'and a long sentence '.repeat(8)}`),
        },
      },
    ],
  });
  expect(edited.status, JSON.stringify(edited.data)).toBe(200);
  const next = await call(page, ADMIN, 'templates.publish', { templateId });
  expect(next.status, JSON.stringify(next.data)).toBe(200);

  await page.goto(
    `http://${ADMIN}/upgrades/review?tenantId=${made.data.id}&templateId=${templateId}&version=${next.data.version}`,
  );
  await expect(page.locator('[data-slot="review-unit"]').first()).toBeVisible();
  await scanBoth(page, 'upgrade review');
});
