import { test, expect } from '@playwright/test';

test.describe('Public Lobby', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('displays empty state when no public games available', async ({ page }) => {
    // Navigate to public lobby
    await page.click('text=Find spil');
    await expect(page).toHaveURL('/find-spil');

    // Should show empty state message
    await expect(page.getByText('Ingen offentlige spil')).toBeVisible();
    await expect(page.getByText('Opret et offentligt spil')).toBeVisible();
  });

  test('displays list of available public games', async ({ browser }) => {
    const host = await browser.newPage();
    const player = await browser.newPage();

    // Host creates a public game
    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('Vært');
    await host.getByRole('switch', { name: 'Offentligt spil' }).check();
    await host.getByRole('button', { name: 'Opret spil' }).click();
    await expect(host).toHaveURL('/lobby');

    // Get room code
    const roomCode = await host.getByTestId('room-code').textContent();

    // Player navigates to public lobby
    await player.goto('/find-spil');

    // Should see the public game listed
    await expect(player.getByText('Vært')).toBeVisible();
    await expect(player.getByText(roomCode!)).toBeVisible();
    await expect(player.getByText('1/8 spillere')).toBeVisible();
    await expect(player.getByRole('button', { name: 'Deltag' })).toBeEnabled();

    await host.close();
    await player.close();
  });

  test('disables join button for full rooms', async ({ browser }) => {
    const host = await browser.newPage();
    const viewer = await browser.newPage();

    // Create a public game with only 2 players max
    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('Vært');
    await host.getByRole('switch', { name: 'Offentligt spil' }).check();
    await host.getByLabel('Max spillere').fill('2');
    await host.getByRole('button', { name: 'Opret spil' }).click();
    await expect(host).toHaveURL('/lobby');

    // Add second player to fill the room
    const player2 = await browser.newPage();
    const roomCode = await host.getByTestId('room-code').textContent();
    await player2.goto('/');
    await player2.getByPlaceholder('Dit navn').fill('Spiller2');
    await player2.getByPlaceholder('Indtast rumkode').fill(roomCode!);
    await player2.getByRole('button', { name: 'Deltag i spil' }).click();

    // Viewer checks public lobby
    await viewer.goto('/find-spil');

    // Join button should be disabled for full room
    await expect(viewer.getByText('2/2 spillere')).toBeVisible();
    await expect(viewer.getByRole('button', { name: 'Deltag' })).toBeDisabled();

    await host.close();
    await player2.close();
    await viewer.close();
  });

  test('auto-refreshes list every 3-5 seconds', async ({ browser }) => {
    const viewer = await browser.newPage();
    const host = await browser.newPage();

    // Viewer opens public lobby (empty)
    await viewer.goto('/find-spil');
    await expect(viewer.getByText('Ingen offentlige spil')).toBeVisible();

    // Host creates a public game
    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('NytSpil');
    await host.getByRole('switch', { name: 'Offentligt spil' }).check();
    await host.getByRole('button', { name: 'Opret spil' }).click();

    // Wait for auto-refresh (max 5 seconds + buffer)
    await expect(viewer.getByText('NytSpil')).toBeVisible({ timeout: 6000 });

    await viewer.close();
    await host.close();
  });

  test('allows joining a public game from the lobby', async ({ browser }) => {
    const host = await browser.newPage();
    const player = await browser.newPage();

    // Host creates public game
    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('Vært');
    await host.getByRole('switch', { name: 'Offentligt spil' }).check();
    await host.getByRole('button', { name: 'Opret spil' }).click();

    const roomCode = await host.getByTestId('room-code').textContent();

    // Player navigates to public lobby
    await player.goto('/find-spil');

    // Fill in player name
    await player.getByPlaceholder('Dit navn').fill('Gæst');

    // Click join button for the game
    await player.getByRole('button', { name: 'Deltag' }).first().click();

    // Should navigate to lobby
    await expect(player).toHaveURL('/lobby');
    await expect(player.getByTestId('room-code')).toHaveText(roomCode!);

    // Host should see the new player
    await expect(host.getByText('Gæst')).toBeVisible({ timeout: 3000 });

    await host.close();
    await player.close();
  });

  test('public lobby page is mobile responsive', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 }); // iPhone SE

    await page.click('text=Find spil');
    await expect(page).toHaveURL('/find-spil');

    // Check no horizontal scroll
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);

    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
});

test.describe('Home Page Public Game Toggle', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('displays public game toggle on room creation', async ({ page }) => {
    await expect(page.getByRole('switch', { name: 'Offentligt spil' })).toBeVisible();
  });

  test('creates public room when toggle is enabled', async ({ page }) => {
    await page.getByPlaceholder('Dit navn').fill('Vært');
    await page.getByRole('switch', { name: 'Offentligt spil' }).check();
    await page.getByRole('button', { name: 'Opret spil' }).click();

    await expect(page).toHaveURL('/lobby');

    // Room should appear in public lobby
    const newPage = await page.context().newPage();
    await newPage.goto('/find-spil');
    await expect(newPage.getByText('Vært')).toBeVisible({ timeout: 6000 });
    await newPage.close();
  });

  test('creates private room when toggle is disabled', async ({ page }) => {
    await page.getByPlaceholder('Dit navn').fill('Vært');
    // Don't check the toggle - default is private
    await page.getByRole('button', { name: 'Opret spil' }).click();

    await expect(page).toHaveURL('/lobby');

    // Room should NOT appear in public lobby
    const newPage = await page.context().newPage();
    await newPage.goto('/find-spil');
    await expect(newPage.getByText('Ingen offentlige spil')).toBeVisible();
    await newPage.close();
  });

  test('displays min/max player controls when creating public game', async ({ page }) => {
    await page.getByRole('switch', { name: 'Offentligt spil' }).check();

    await expect(page.getByLabel('Min spillere')).toBeVisible();
    await expect(page.getByLabel('Max spillere')).toBeVisible();
  });
});

test.describe('Public Lobby Navigation', () => {
  test('navigates to public lobby from home page', async ({ page }) => {
    await page.goto('/');

    await page.click('text=Find spil');

    await expect(page).toHaveURL('/find-spil');
    await expect(page.getByRole('heading', { name: 'Find offentlige spil' })).toBeVisible();
  });

  test('navigates back to home from public lobby', async ({ page }) => {
    await page.goto('/find-spil');

    await page.click('text=Tilbage');

    await expect(page).toHaveURL('/');
  });
});
