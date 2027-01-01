import { test, expect, type Browser, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

const LONG_NAME = 'Nora Nørgaard-Ågesen'; // 20 characters, the longest a player can enter

async function openLobby(browser: Browser, names: string[]) {
  const request = (await browser.newContext()).request;
  const game = await playThroughApi(request, names, 'LOBBY');
  const pages = await Promise.all(game.playerIds.map(async (playerId, i) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate(([roomId, roomCode, id, hostId]) => {
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', roomCode);
      localStorage.setItem('myPlayerId', id);
      localStorage.setItem('myHostId', hostId);
    }, [game.roomId, game.roomCode, playerId, i === 0 ? playerId : '']);
    await page.goto('/lobby');
    await expect(page.getByText(`Spillere (${names.length})`)).toBeVisible();
    return page;
  }));
  return { game, pages, closeAll: () => Promise.all(pages.map((p) => p.context().close())) };
}

const removeButtons = (page: Page) => page.getByRole('button', { name: /^Fjern / });

test.describe('Remove a player in the lobby', () => {
  test('the removed player is told, can come back, and is only listed once', async ({ browser }) => {
    const { game, pages: [host, ali, nora], closeAll } = await openLobby(browser, ['Mette', 'Ali', LONG_NAME]);
    await expect(removeButtons(host)).toHaveCount(2);
    await expect(removeButtons(ali)).toHaveCount(0);
    const button = host.getByRole('button', { name: `Fjern ${LONG_NAME}` });
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(await host.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // Nothing happens until the host confirms
    await button.click();
    await expect(host.getByRole('heading', { name: `Fjern ${LONG_NAME}?` })).toBeVisible();
    expect(await host.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await host.getByRole('button', { name: 'Annuller' }).click();
    await expect(removeButtons(host)).toHaveCount(2);

    await button.click();
    await host.getByRole('button', { name: 'Fjern', exact: true }).click();
    for (const page of [host, ali]) await expect(page.getByText('Spillere (2)')).toBeVisible({ timeout: 5000 });
    await expect(nora.getByText('Værten har fjernet dig fra rummet.')).toBeVisible({ timeout: 5000 });
    await expect(nora).toHaveURL('/');
    await expect(nora.getByRole('button', { name: /^Fortsæt spillet/ })).toHaveCount(0);

    await nora.goto(`/join/${game.roomCode}`);
    await nora.getByPlaceholder('Dit navn').fill(LONG_NAME);
    await nora.getByRole('button', { name: 'Deltag i spil' }).click();
    for (const page of [host, ali, nora]) {
      await expect(page.getByText('Spillere (3)')).toBeVisible({ timeout: 5000 });
      await expect(page.getByText(LONG_NAME, { exact: true })).toHaveCount(1);
    }
    await closeAll();
  });

  test('the code is filled in for a removed player, and the game goes on without them', async ({ browser }) => {
    const { game, pages: [host, ali, nora], closeAll } = await openLobby(browser, ['Mette', 'Ali', 'Nora']);
    await host.getByRole('button', { name: 'Fjern Nora' }).click();
    await host.getByRole('button', { name: 'Fjern', exact: true }).click();
    await expect(nora.getByPlaceholder('Indtast rumkode')).toHaveValue(game.roomCode, { timeout: 5000 });
    await expect(host.getByText('Spillere (2)')).toBeVisible({ timeout: 5000 });

    await host.getByRole('button', { name: 'Start spillet' }).click();
    await host.getByPlaceholder(/F.eks/).fill('sol');
    await host.getByRole('button', { name: 'Indsend' }).click();
    await expect(host.getByText('Mangler: Ali', { exact: true })).toBeVisible();
    await expect(ali.getByText('Runde 1 af 3')).toBeVisible();
    await closeAll();
  });

  test('a failure is shown, and the name stays', async ({ browser }) => {
    const { pages: [host], closeAll } = await openLobby(browser, ['Mette', 'Nora']);
    await host.route('**/remove-player', (route) => route.abort());
    await host.getByRole('button', { name: 'Fjern Nora' }).click();
    await host.getByRole('button', { name: 'Fjern', exact: true }).click();
    await expect(host.getByText('Kunne ikke fjerne spilleren. Prøv igen.')).toBeVisible();
    await expect(host.getByRole('button', { name: 'Fjern Nora' })).toBeEnabled();

    await host.unroute('**/remove-player');
    await host.getByRole('button', { name: 'Fjern Nora' }).click();
    await host.screenshot({ path: test.info().outputPath('confirm.png') });
    await host.getByRole('button', { name: 'Fjern', exact: true }).click();
    await expect(host.getByText('Spillere (1)')).toBeVisible({ timeout: 5000 });
    await closeAll();
  });
});
