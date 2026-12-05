import { expect, test } from '@playwright/test';

const MOBILE_VIEWPORT = { width: 390, height: 844 };

test.describe('Two-Phone Real-Time Sync & Offline Recovery', () => {
  test('syncs expenses, balances, Smart Settlement toggle, and offline writes across two mobile contexts', async ({
    browser,
  }) => {
    const contextA = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const contextB = await browser.newContext({ viewport: MOBILE_VIEWPORT });

    const phoneA = await contextA.newPage();
    const phoneB = await contextB.newPage();

    try {
      // 1. Phone A opens Home and verifies Firebase is configured
      await phoneA.goto('/');
      const missingEnvBanner = phoneA.getByText('Firebase not configured.');
      if (await missingEnvBanner.isVisible().catch(() => false)) {
        throw new Error(
          'Firebase .env is not configured. Copy .env.example to .env with valid VITE_FIREBASE_* keys before running Playwright E2E sync tests.',
        );
      }

      // 2. Phone A creates a group with 3 members: Gaurav, Anish, Navdeep
      await phoneA.getByRole('button', { name: 'Create Group' }).click();
      await phoneA.getByLabel('Group Name').fill('Goa Sync Test');
      await phoneA.getByPlaceholder('Friend 1 name').fill('Gaurav');
      await phoneA.getByPlaceholder('Friend 2 name').fill('Anish');
      await phoneA.getByRole('button', { name: 'Add Friend' }).click();
      await phoneA.getByPlaceholder('Friend 3 name').fill('Navdeep');
      await phoneA.getByRole('button', { name: 'Create Group & Open' }).click();

      await phoneA.waitForURL(/\/g\/.+/, { timeout: 20_000 });
      const groupUrl = phoneA.url();

      // Phone A identifies as Gaurav
      await expect(
        phoneA.getByRole('heading', { name: 'Who are you in this group?' }),
      ).toBeVisible();
      await phoneA.getByRole('button', { name: 'Gaurav' }).click();

      // 3. Phone B opens the copied group URL and selects Anish
      await phoneB.goto(groupUrl);
      await expect(
        phoneB.getByRole('heading', { name: 'Who are you in this group?' }),
      ).toBeVisible({ timeout: 20_000 });
      await phoneB.getByRole('button', { name: 'Anish' }).click();

      // 4. Phone A adds an expense (₹900, split equally)
      await phoneA.getByRole('button', { name: 'Add Expense' }).click();
      await phoneA.getByLabel('Description').fill('Beach Villa');
      await phoneA.getByLabel('Amount (₹)').fill('900');
      await phoneA.getByRole('button', { name: 'Save Expense' }).click();

      // Assert Phone B automatically displays the expense & "You owe Gaurav ₹300" without reload
      await expect(phoneB.getByText('Beach Villa')).toBeVisible({
        timeout: 15_000,
      });
      await expect(phoneB.getByText(/You owe Gaurav ₹300/)).toBeVisible({
        timeout: 15_000,
      });

      // 5. Phone A toggles Smart Settlement off and back on; assert Phone B reflects live
      const switchA = phoneA.getByRole('switch', {
        name: 'Toggle Smart Settlement',
      });
      const switchB = phoneB.getByRole('switch', {
        name: 'Toggle Smart Settlement',
      });

      await expect(switchA).toHaveAttribute('aria-checked', 'true');
      await expect(switchB).toHaveAttribute('aria-checked', 'true');

      await switchA.click();
      await expect(switchA).toHaveAttribute('aria-checked', 'false');
      await expect(switchB).toHaveAttribute('aria-checked', 'false', {
        timeout: 15_000,
      });

      await switchA.click();
      await expect(switchA).toHaveAttribute('aria-checked', 'true');
      await expect(switchB).toHaveAttribute('aria-checked', 'true', {
        timeout: 15_000,
      });

      // 6. Set Phone B offline, add an expense on Phone B, restore network, assert Phone A syncs
      await contextB.setOffline(true);
      await expect(phoneB.getByText(/Offline mode/)).toBeVisible();

      await phoneB.getByRole('button', { name: 'Add Expense' }).click();
      await phoneB.getByLabel('Description').fill('Offline Ferry Tickets');
      await phoneB.getByLabel('Amount (₹)').fill('600');
      await phoneB.getByRole('button', { name: 'Save Expense' }).click();

      // Confirm optimistic local display on Phone B while offline
      await expect(phoneB.getByText('Offline Ferry Tickets')).toBeVisible();

      // Restore network on Phone B and verify Phone A receives the synced expense & updated Smart Settlement
      await contextB.setOffline(false);
      await expect(phoneA.getByText('Offline Ferry Tickets')).toBeVisible({
        timeout: 20_000,
      });
      await expect(phoneA.getByText(/Navdeep owes you ₹400/)).toBeVisible({
        timeout: 15_000,
      });
      await expect(phoneB.getByText(/Navdeep owes you ₹100/)).toBeVisible({
        timeout: 15_000,
      });
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
