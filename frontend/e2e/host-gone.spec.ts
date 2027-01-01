import { test, expect, type Browser, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

const WITHIN = { timeout: 5000 };
const WAITING = 'Venter på at værten starter nyt spil...';
const AWAY = 'Værten er væk lige nu.';
const ENDED = 'Værten har afsluttet spillet.';

/** Opens the end screen for every player. The first name is the host. */
async function openEndScreen(browser: Browser, names: string[]) {
  const apiContext = await browser.newContext();
  const game = await playThroughApi(apiContext.request, names, 'REVEAL');
  const cardCount = names.length * (names.length + 1);
  for (let step = 0; step < cardCount; step++) {
    const res = await apiContext.request.post(`/api/rooms/${game.roomId}/reveal/next`, {
      data: { playerId: game.playerIds[0], step },
    });
    expect(res.ok()).toBe(true);
  }
  await apiContext.close();

  const pages = await Promise.all(game.playerIds.map(async (playerId, i) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
    await context.addInitScript(([roomId, roomCode, id, hostId]) => {
      // Only the first load, so that leaving the game is not undone
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', roomCode);
      localStorage.setItem('myPlayerId', id);
      localStorage.setItem('myHostId', hostId);
    }, [game.roomId, game.roomCode, playerId, i === 0 ? playerId : '']);
    const page = await context.newPage();
    await page.goto('/reveal');
    await expect(page.getByText('Spillet er slut')).toBeVisible();
    return page;
  }));
  return { pages, closeAll: () => Promise.all(pages.map((p) => p.context().close())) };
}

async function leave(page: Page) {
  await page.getByRole('button', { name: 'Tilbage til start' }).click();
  await expect(page).toHaveURL('/');
}

test.describe('End screen without the host', () => {
  test('says whether the host is there, away or has ended the game', async ({ browser }) => {
    test.slow(); // The host only counts as gone after 30s
    const { pages: [host, jonas, sofie, ali], closeAll } = await openEndScreen(browser, ['Mette', 'Jonas', 'Sofie', 'Ali']);

    for (const p of [jonas, sofie, ali]) await expect(p.getByText(WAITING)).toBeVisible(WITHIN);
    await leave(jonas);

    await host.goto('about:blank');
    for (const p of [sofie, ali]) {
      await expect(p.getByText(AWAY)).toBeVisible({ timeout: 45000 });
      await expect(p.getByText(WAITING)).toHaveCount(0);
      await expect(p).toHaveURL('/reveal');
    }
    await leave(sofie);

    await host.goto('/reveal');
    await expect(ali.getByText(WAITING)).toBeVisible({ timeout: 10000 });
    await expect(ali.getByText(AWAY)).toHaveCount(0);

    await leave(host);
    await expect(ali.getByText(ENDED)).toBeVisible(WITHIN);
    await expect(ali.getByText(WAITING)).toHaveCount(0);

    await ali.reload();
    await expect(ali.getByText(ENDED)).toBeVisible(WITHIN);
    await expect(ali).toHaveURL('/reveal');
    await leave(ali);

    await closeAll();
  });

  test('play again never says that the host ended the game', async ({ browser }) => {
    const { pages: [host, jonas], closeAll } = await openEndScreen(browser, ['Mette', 'Jonas']);

    // A slow join keeps the end screen up after the old room is done
    let joinStarted = false;
    await jonas.route('**/api/rooms/*/join', async (route) => {
      joinStarted = true;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await jonas.evaluate((ended) => {
      const w = window as unknown as { sawEnded: boolean };
      w.sawEnded = false;
      new MutationObserver(() => {
        if (document.body.textContent?.includes(ended)) w.sawEnded = true;
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    }, ENDED);

    await host.getByRole('button', { name: 'Spil igen' }).click();
    await expect.poll(() => joinStarted, WITHIN).toBe(true);
    await expect(jonas.getByText(WAITING)).toBeVisible();
    await expect(jonas).toHaveURL('/lobby', { timeout: 10000 });
    expect(await jonas.evaluate(() => (window as unknown as { sawEnded: boolean }).sawEnded)).toBe(false);

    await closeAll();
  });

  test('a player who could not follow can try again and only joins once', async ({ browser }) => {
    const { pages: [host, jonas], closeAll } = await openEndScreen(browser, ['Mette', 'Jonas']);

    // First the request is lost, then only the answer, and then it works
    let attempts = 0;
    await jonas.route('**/api/rooms/*/join', async (route) => {
      attempts++;
      if (attempts === 1) return route.abort();
      if (attempts === 2) {
        expect((await route.fetch()).ok()).toBe(true);
        return route.abort();
      }
      return route.continue();
    });

    await host.getByRole('button', { name: 'Spil igen' }).click();
    await expect(host).toHaveURL('/lobby');
    const retry = jonas.getByRole('button', { name: 'Prøv igen' });
    for (const attempt of [1, 2]) {
      await expect(retry).toBeEnabled(WITHIN);
      expect(attempts).toBe(attempt);
      await expect(jonas.getByText('Du kom ikke med i det nye spil.')).toBeVisible();
      await expect(jonas.getByText(WAITING)).toHaveCount(0);
      await retry.click();
    }

    await expect(jonas).toHaveURL('/lobby', WITHIN);
    await expect(host.getByText('Jonas', { exact: true })).toHaveCount(1, WITHIN);
    const code = await host.evaluate(() => localStorage.getItem('myRoomCode'));
    const room = await (await host.request.get(`/api/rooms/${code}`)).json();
    expect(room.players.map((p: { name: string }) => p.name)).toEqual(['Mette', 'Jonas']);

    await closeAll();
  });
});
