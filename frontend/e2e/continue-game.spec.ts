import { test, expect, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

test.use({ viewport: { width: 390, height: 760 } });

const names = ['Mette', 'Ali'];
const continueButton = (page: Page) => page.getByRole('button', { name: /^Fortsæt spillet/ });
const storedPlayer = (page: Page) => page.evaluate(() => localStorage.getItem('myPlayerId'));

type Game = Awaited<ReturnType<typeof playThroughApi>>;

/** Opens the page as Ali, who has closed the tab and comes back on the same phone. */
async function comeBack(page: Page, game: Game, path = '/') {
  await page.addInitScript(([roomId, roomCode, playerId]) => {
    if (sessionStorage.getItem('prepared')) return;
    sessionStorage.setItem('prepared', 'yes');
    localStorage.setItem('myRoomId', roomId);
    localStorage.setItem('myRoomCode', roomCode);
    localStorage.setItem('myPlayerId', playerId);
    localStorage.setItem('myHostId', '');
  }, [game.roomId, game.roomCode, game.playerIds[1]]);
  await page.goto(path);
}

async function expectNoButton(page: Page) {
  await expect(page.getByPlaceholder('Dit navn')).toBeVisible();
  await expect(page.getByText('Leder efter dit spil...')).toHaveCount(0);
  await expect(continueButton(page)).toHaveCount(0);
}

test.describe('Continue game', () => {
  for (const [status, url] of [['LOBBY', '/lobby'], ['ACTIVE', '/play'], ['REVEAL', '/reveal']] as const) {
    test(`leads from the front page to ${url}`, async ({ page, request }) => {
      const game = await playThroughApi(request, names, status);
      await comeBack(page, game);

      await expect(continueButton(page)).toHaveText(`Fortsæt spillet (${game.roomCode})`);
      await expect(continueButton(page)).toBeInViewport({ ratio: 1 });
      await continueButton(page).click();
      await expect(page).toHaveURL(url);
      expect(await storedPlayer(page)).toBe(game.playerIds[1]);
    });
  }

  test('is offered on the invitation link to the same room', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'ACTIVE');
    await comeBack(page, game, `/join/${game.roomCode.toLowerCase()}`);

    await expect(continueButton(page)).toBeInViewport({ ratio: 1 });
    await continueButton(page).click();
    await expect(page).toHaveURL('/play');
  });

  test('a link to another room still lets the player join there', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'ACTIVE');
    const other = await playThroughApi(request, ['Jonas'], 'LOBBY');
    await comeBack(page, game, `/join/${other.roomCode}`);

    await expectNoButton(page);
    await page.getByPlaceholder('Dit navn').fill('Ali');
    await page.getByRole('button', { name: 'Deltag i spil' }).click();
    await expect(page).toHaveURL('/lobby');
    await expect(page.getByTestId('room-code')).toHaveText(other.roomCode);
    await expect(page.getByText('Jonas')).toBeVisible();
  });

  test('is not shown when the game is over, unknown or never played', async ({ page, request }) => {
    await page.goto('/');
    await expectNoButton(page);

    const game = await playThroughApi(request, names, 'REVEAL');
    await request.post(`/api/rooms/${game.roomId}/done`, { data: { playerId: game.playerIds[0] } });
    await comeBack(page, game);
    await expectNoButton(page);

    await page.evaluate(() => localStorage.setItem('myRoomCode', 'XXXXXX'));
    await page.reload();
    await expectNoButton(page);
  });

  for (const failure of ['network', 'server'] as const) {
    test(`keeps the place when the ${failure} fails, and a new attempt works`, async ({ page, request }) => {
      const game = await playThroughApi(request, names, 'ACTIVE');
      const fail = () => page.route('**/api/rooms/**', (route) =>
        failure === 'network' ? route.abort() : route.fulfill({ status: 502, body: 'Bad gateway' }));

      await fail();
      await comeBack(page, game);
      await continueButton(page).click();
      await expect(page.getByText('Kunne ikke få forbindelse til spillet. Prøv igen.')).toBeVisible();
      expect(await storedPlayer(page)).toBe(game.playerIds[1]);

      // The menu behaves the same way
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const menu = page.getByRole('menu');
      await menu.getByRole('button', { name: /Genopret forbindelse/ }).click();
      await expect(menu.getByText('Kunne ikke få forbindelse til spillet. Prøv igen.')).toBeVisible();
      expect(await storedPlayer(page)).toBe(game.playerIds[1]);

      await page.unrouteAll();
      await menu.getByRole('button', { name: /Genopret forbindelse/ }).click();
      await expect(page).toHaveURL('/play');

      await fail();
      await page.goto('/');
      await expect(continueButton(page)).toBeVisible();
      await page.unrouteAll();
      await continueButton(page).click();
      await expect(page).toHaveURL('/play');
    });
  }

  test('gives up the place when the game ended in the meantime', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'REVEAL');
    await comeBack(page, game);
    await expect(continueButton(page)).toBeVisible();
    await request.post(`/api/rooms/${game.roomId}/done`, { data: { playerId: game.playerIds[0] } });

    await continueButton(page).click();
    await expect(page.getByText('Spillet er slut eller findes ikke længere.')).toBeVisible();
    await expect(continueButton(page)).toHaveCount(0);
    expect(await storedPlayer(page)).toBeNull();
  });
});
