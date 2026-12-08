// The staff flow of a custom role (requirement Q12.9): the owner makes a role that holds only
// `tenants.read`, gives it to a new staff user on the Users screen, and that person, signing in for
// the first time, sees only what the role allows. Disabling the user ends their session.
import { expect, test } from '@playwright/test';
import { call, unique } from '../helpers';
import { ADMIN, firstSignInStaff, signInStaff } from './helpers';

test('a role made in the screen limits what the staff member it is given to can do', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const roleKey = unique('reader');
  const roleName = `Reader ${roleKey}`;
  const email = `${unique('staff')}@staff.test`;
  const name = `Staff ${roleKey}`;

  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await page.getByRole('link', { name: 'Staff', exact: true }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/staff/roles`);

  // A role of one permission, through the roles form.
  await page.getByRole('button', { name: 'Create role' }).click();
  const roleForm = page.locator('[data-slot="role-form"]');
  await roleForm.getByLabel('Key', { exact: true }).fill(roleKey);
  await roleForm.getByLabel('Name', { exact: true }).fill(roleName);
  await roleForm.locator('[data-permission="tenants.read"]').getByRole('checkbox').click();
  await roleForm.getByRole('button', { name: 'Save role' }).click();
  await expect(page.locator(`[data-role="${roleKey}"]`)).toBeVisible();

  // A staff user with that role, on the Users screen.
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/staff/users`);
  await expect(page.locator('[data-user="owner@staff.test"]')).toBeVisible();
  await page.getByRole('button', { name: 'Add user' }).click();
  const userForm = page.locator('[data-slot="user-form"]');
  await userForm.getByLabel('Email').fill(email);
  await userForm.getByLabel('Name', { exact: true }).fill(name);
  await userForm.getByLabel('Role', { exact: true }).selectOption({ label: roleName });
  await userForm.getByRole('button', { name: 'Add user' }).click();
  const row = page.locator(`[data-user="${email}"]`);
  await expect(row).toBeVisible();
  await expect(row.getByLabel(`Role of ${name}`)).toHaveValue(roleKey);
  await expect(row).toContainText('Not yet');

  // The same address again is refused next to the field.
  await page.getByRole('button', { name: 'Add user' }).click();
  await userForm.getByLabel('Email').fill(email);
  await userForm.getByLabel('Name', { exact: true }).fill(name);
  await userForm.getByRole('button', { name: 'Add user' }).click();
  await expect(userForm.getByRole('alert')).toContainText('already exists');
  await userForm.getByRole('button', { name: 'Cancel' }).click();

  // The new member signs in for the first time in a context of their own.
  const context = await browser.newContext();
  try {
    const member = await context.newPage();
    await firstSignInStaff(member, email);
    await expect(member.getByRole('heading', { name: 'Tenants' })).toBeVisible();
    const nav = member.locator('[data-slot="sidebar"]').first();
    await expect(nav.getByRole('link', { name: 'Tenants' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Staff', exact: true })).toHaveCount(0);
    // Nor the entries of the permissions `main` added, which the role does not hold either.
    await expect(nav.getByRole('link', { name: 'Operations', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Service credits', exact: true })).toHaveCount(0);
    const made = await call(member, ADMIN, 'tenants.create', {
      name: 'Not allowed',
      subdomain: unique('no'),
      ownerEmail: `${unique('o')}@example.test`,
      planKey: 'standard',
    });
    expect(made.status).toBe(403);
    await member.goto(`http://${ADMIN}/staff/roles`);
    await expect(member.getByText('You do not have access to manage staff.')).toBeVisible();
    expect((await call(member, ADMIN, 'staff.me')).status).toBe(200);

    // The owner disables the member: their next call is refused as not signed in.
    await row.getByRole('button', { name: `Disable ${name}` }).click();
    await expect(row).toHaveAttribute('data-disabled', 'true');
    await expect(row).toContainText('Disabled');
    expect((await call(member, ADMIN, 'staff.me')).status).toBe(401);
  } finally {
    await context.close();
  }
});

test('the owner cannot disable their own account', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/staff/users`);
  const row = page.locator('[data-user="owner@staff.test"]');
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /^Disable / }).click();
  await expect(row.getByRole('alert')).toContainText('You cannot change your own account.');
  await expect(row).toHaveAttribute('data-disabled', 'false');
  expect((await call(page, ADMIN, 'staff.me')).status).toBe(200);
});
