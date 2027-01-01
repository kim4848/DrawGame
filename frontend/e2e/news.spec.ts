import { test, expect, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

test.use({ viewport: { width: 390, height: 760 } });

// The tests use their own news, so the real ones can never make them fail and stop a release
const entry = (id: number) => ({ id, date: `2026-12-${20 + id}`, title: `Nyhed ${id}`, text: `Tekst ${id}` });
const useNews = (page: Page, newestId: number) => page.route('**/src/news.json*', (route) => route.fulfill({
  contentType: 'text/javascript',
  body: `export default ${JSON.stringify(Array.from({ length: newestId }, (_, i) => entry(newestId - i)))}`,
}));

test.beforeEach(({ page }) => useNews(page, 7));

const dots = (page: Page) => page.getByTestId('news-dot');
const menuButton = (page: Page) => page.getByRole('button', { name: /^Menu/ });
const newsItem = (page: Page) => page.getByRole('menu').getByRole('button', { name: /^Nyheder/ });

/** The player was here before the newest entry was added. */
const hasMissedOne = (page: Page) => page.addInitScript(() => {
  if (!localStorage.getItem('lastSeenNews')) localStorage.setItem('lastSeenNews', '6');
});

test.describe('News', () => {
  test('the page shows the five newest and leads back', async ({ page }) => {
    await page.goto('/');
    await menuButton(page).click();
    await newsItem(page).click();
    await expect(page).toHaveURL('/nyheder');
    await page.reload();

    await expect(page.getByRole('heading', { level: 1, name: 'Nyheder' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([7, 6, 5, 4, 3].map((id) => `Nyhed ${id}`));
    await expect(page.getByRole('listitem').first()).toContainText('Tekst 7');
    await expect(page.getByText('27. december 2026')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await page.getByRole('button', { name: 'Tilbage til forsiden' }).click();
    await expect(page).toHaveURL('/');
  });

  test('the page shows all entries when there are fewer than five', async ({ page }) => {
    await useNews(page, 2);
    await page.goto('/nyheder');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Nyhed 2', 'Nyhed 1']);
  });

  test('a new player gets no dot', async ({ page }) => {
    for (let visit = 0; visit < 2; visit++) {
      await page.goto('/');
      await menuButton(page).click();
      await expect(newsItem(page)).toBeVisible();
      await expect(dots(page)).toHaveCount(0);
    }
  });

  test('the dot is shown until the page is opened', async ({ page }) => {
    await hasMissedOne(page);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Menu, der er nyheder' })).toBeVisible();
    await menuButton(page).click();
    await expect(dots(page)).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Nyheder (nyt)' })).toBeVisible();

    await newsItem(page).click();
    await expect(page).toHaveURL('/nyheder');
    await expect(dots(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Tilbage til forsiden' }).click();
    await expect(page.getByPlaceholder('Dit navn')).toBeVisible();
    await expect(dots(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
    await expect(dots(page)).toHaveCount(0);

    await useNews(page, 8);
    await page.reload();
    await expect(dots(page)).toHaveCount(1);
  });

  test('neither the dot nor the page is offered during a game', async ({ page, request }) => {
    await hasMissedOne(page);
    for (const [status, url] of [['LOBBY', '/lobby'], ['ACTIVE', '/play'], ['REVEAL', '/reveal']] as const) {
      const game = await playThroughApi(request, ['Mette', 'Ali'], status);
      await page.goto('/');
      await expect(dots(page)).toHaveCount(1);
      await page.evaluate(([roomId, roomCode, playerId]) => {
        localStorage.setItem('myRoomId', roomId);
        localStorage.setItem('myRoomCode', roomCode);
        localStorage.setItem('myPlayerId', playerId);
      }, [game.roomId, game.roomCode, game.playerIds[1]]);
      await page.goto(url);
      await menuButton(page).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(newsItem(page)).toHaveCount(0);
      await expect(dots(page)).toHaveCount(0);
      await expect(page).toHaveURL(url);
    }
  });

  for (const broken of ['only saving', 'all access']) {
    test(`works when ${broken} to localStorage fails`, async ({ page }) => {
      await page.addInitScript((all) => {
        const fail = () => { throw new DOMException('Blocked', 'SecurityError'); };
        Storage.prototype.setItem = fail;
        if (all) Object.defineProperty(window, 'localStorage', { get: fail });
      }, broken === 'all access');
      await page.goto('/');
      await menuButton(page).click();
      await expect(dots(page)).toHaveCount(0);
      await newsItem(page).click();
      await expect(page.getByRole('heading', { level: 2 })).toHaveCount(5);
      await page.getByRole('button', { name: 'Tilbage til forsiden' }).click();
      await expect(page.getByPlaceholder('Dit navn')).toBeVisible();
      await expect(dots(page)).toHaveCount(0);
    });
  }
});
