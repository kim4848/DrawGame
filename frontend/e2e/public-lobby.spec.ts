import { test, expect, type Page } from '@playwright/test';

// Tests run in parallel against the same database, so each one only looks at its own room

async function createRoom(page: Page, { isPublic = true, maxPlayers }: { isPublic?: boolean; maxPlayers?: number } = {}) {
  await page.goto('/');
  await page.getByPlaceholder('Dit navn').fill('Vært');
  if (isPublic) await page.getByRole('switch', { name: 'Offentligt spil' }).check();
  if (maxPlayers) await page.getByLabel('Max spillere').fill(String(maxPlayers));
  await page.getByRole('button', { name: 'Opret spil' }).click();
  await expect(page).toHaveURL('/lobby');
  return (await page.getByTestId('room-code').textContent())!;
}

const roomCard = (page: Page, roomCode: string) => page.locator('.clay-card').filter({ hasText: roomCode });

test.describe('Public Lobby', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('displays empty state when no public games available', async ({ page }) => {
    await page.route('**/api/rooms/public', route => route.fulfill({ json: { rooms: [] } }));
    await page.click('text=Find spil');
    await expect(page).toHaveURL('/find-spil');

    await expect(page.getByText('Ingen offentlige spil')).toBeVisible();
    await expect(page.getByText('Opret et offentligt spil')).toBeVisible();
  });

  test('displays list of available public games', async ({ browser }) => {
    const host = await browser.newPage();
    const player = await browser.newPage();
    const roomCode = await createRoom(host);

    await player.goto('/find-spil');
    const card = roomCard(player, roomCode);
    await expect(card.getByText('Vært')).toBeVisible();
    await expect(card.getByText('1/8 spillere')).toBeVisible();

    // A name is required to join
    await expect(card.getByRole('button', { name: 'Deltag' })).toBeDisabled();
    await player.getByPlaceholder('Dit navn').fill('Gæst');
    await expect(card.getByRole('button', { name: 'Deltag' })).toBeEnabled();

    await host.close();
    await player.close();
  });

  test('removes full rooms from the list', async ({ browser }) => {
    const host = await browser.newPage();
    const viewer = await browser.newPage();
    const player2 = await browser.newPage();
    const roomCode = await createRoom(host, { maxPlayers: 2 });

    await viewer.goto('/find-spil');
    await expect(roomCard(viewer, roomCode).getByText('1/2 spillere')).toBeVisible();

    await player2.goto('/');
    await player2.getByPlaceholder('Dit navn').fill('Spiller2');
    await player2.getByPlaceholder('Indtast rumkode').fill(roomCode);
    await player2.getByRole('button', { name: 'Deltag i spil' }).click();
    await expect(player2).toHaveURL('/lobby');

    await expect(roomCard(viewer, roomCode)).toHaveCount(0, { timeout: 6000 });

    await host.close();
    await player2.close();
    await viewer.close();
  });

  test('auto-refreshes list every 3-5 seconds', async ({ browser }) => {
    const viewer = await browser.newPage();
    const host = await browser.newPage();

    // The viewer has the list open before the room exists
    await viewer.goto('/find-spil');
    const roomCode = await createRoom(host);

    await expect(roomCard(viewer, roomCode)).toBeVisible({ timeout: 6000 });

    await viewer.close();
    await host.close();
  });

  test('allows joining a public game from the lobby', async ({ browser }) => {
    const host = await browser.newPage();
    const player = await browser.newPage();
    const roomCode = await createRoom(host);

    await player.goto('/find-spil');
    await player.getByPlaceholder('Dit navn').fill('Gæst');
    await roomCard(player, roomCode).getByRole('button', { name: 'Deltag' }).click();

    await expect(player).toHaveURL('/lobby');
    await expect(player.getByTestId('room-code')).toHaveText(roomCode);
    await expect(host.getByText('Gæst')).toBeVisible({ timeout: 5000 });

    await host.close();
    await player.close();
  });

  test('hides a room while the host is away, and tells those who wait in it', async ({ browser }) => {
    test.setTimeout(150_000); // The host only counts as gone after 30s
    const AWAY = 'Værten er væk lige nu.';
    const WAITING = 'Venter på at værten starter spillet...';
    const open = async () => (await browser.newContext({ viewport: { width: 390, height: 760 } })).newPage();
    const [host, guest, viewer, late, otherHost, otherGuest] = await Promise.all(Array.from({ length: 6 }, open));
    const roomCode = await createRoom(host);
    const privateCode = await createRoom(otherHost, { isPublic: false });
    const join = async (page: Page, code: string, name: string) => {
      await page.goto(`/join/${code}`);
      await page.getByPlaceholder('Dit navn').fill(name);
      await page.getByRole('button', { name: 'Deltag i spil' }).click();
      await expect(page).toHaveURL('/lobby');
    };
    await join(guest, roomCode, 'Amina');
    await join(otherGuest, privateCode, 'Ali');
    await viewer.goto('/find-spil');

    // Longer than the limit, with the host there all the time
    const end = Date.now() + 35_000;
    while (Date.now() < end) {
      await expect(roomCard(viewer, roomCode)).toBeVisible({ timeout: 4000 });
      expect(await guest.getByText(AWAY).count()).toBe(0);
      await viewer.waitForTimeout(1000);
    }
    await expect(guest.getByText(WAITING)).toBeVisible();

    await Promise.all([host.goto('about:blank'), otherHost.goto('about:blank')]);
    await Promise.all([
      expect(roomCard(viewer, roomCode)).toHaveCount(0, { timeout: 45_000 }),
      expect(guest.getByText(AWAY)).toBeVisible({ timeout: 45_000 }),
      expect(otherGuest.getByText(AWAY)).toBeVisible({ timeout: 45_000 }),
    ]);
    expect(await guest.getByText(WAITING).count()).toBe(0);
    await join(late, roomCode, 'Jonas');
    await expect(late.getByText(AWAY)).toBeVisible({ timeout: 5000 });

    await host.goto('/lobby');
    await Promise.all([
      expect(roomCard(viewer, roomCode)).toBeVisible({ timeout: 15_000 }),
      expect(guest.getByText(WAITING)).toBeVisible({ timeout: 15_000 }),
    ]);
    expect(await guest.getByText(AWAY).count()).toBe(0);
    await Promise.all([host, guest, viewer, late, otherHost, otherGuest].map((p) => p.context().close()));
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
    const roomCode = await createRoom(page);

    const lobby = await page.context().newPage();
    await lobby.goto('/find-spil');
    await expect(roomCard(lobby, roomCode)).toBeVisible({ timeout: 6000 });
  });

  test('creates private room when toggle is disabled', async ({ page }) => {
    const roomCode = await createRoom(page, { isPublic: false });

    const lobby = await page.context().newPage();
    const listResponse = lobby.waitForResponse('**/api/rooms/public');
    await lobby.goto('/find-spil');
    const { rooms } = await (await listResponse).json();
    expect(rooms.map((r: { roomCode: string }) => r.roomCode)).not.toContain(roomCode);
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
