import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

test.use({ viewport: { width: 390, height: 760 } });

const names = ['Mette', 'Ali'];
const continueButton = (page: Page) => page.getByRole('button', { name: /^Fortsæt spillet/ });
const nextButton = (page: Page) => page.getByRole('button', { name: /^Deltag i næste spil/ });
const storedPlayer = (page: Page) => page.evaluate(() => localStorage.getItem('myPlayerId'));

type Game = Awaited<ReturnType<typeof playThroughApi>>;

/** Opens the page as Ali, who has closed the tab and comes back on the same phone. */
async function comeBack(page: Page, game: Game, path = '/', player = 1) {
  await page.addInitScript(([roomId, roomCode, playerId, hostId]) => {
    if (sessionStorage.getItem('prepared')) return;
    sessionStorage.setItem('prepared', 'yes');
    localStorage.setItem('myRoomId', roomId);
    localStorage.setItem('myRoomCode', roomCode);
    localStorage.setItem('myPlayerId', playerId);
    localStorage.setItem('myHostId', hostId);
  }, [game.roomId, game.roomCode, game.playerIds[player], player === 0 ? game.playerIds[0] : '']);
  await page.goto(path);
}

async function expectNoButton(page: Page) {
  await expect(page.getByPlaceholder('Dit navn')).toBeVisible();
  await expect(page.getByText('Leder efter dit spil...')).toHaveCount(0);
  await expect(continueButton(page)).toHaveCount(0);
  await expect(nextButton(page)).toHaveCount(0);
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

test.describe('Next game', () => {
  /** Plays a game to the end, and the host presses play again. */
  async function playAgain(request: APIRequestContext, gameNames = names) {
    const old = await playThroughApi(request, gameNames, 'REVEAL');
    const cardCount = gameNames.length * (gameNames.length + 1);
    const host = { playerId: old.playerIds[0] };
    for (let step = 0; step < cardCount; step++) {
      await request.post(`/api/rooms/${old.roomId}/reveal/next`, { data: { ...host, step } });
    }
    const res = await request.post(`/api/rooms/${old.roomId}/play-again`, { data: host });
    expect(res.ok()).toBe(true);
    return { old, next: (await res.json()) as { roomId: string; roomCode: string; playerId: string } };
  }
  const start = async (request: APIRequestContext, next: { roomId: string; roomCode: string; playerId: string }) => {
    await request.post(`/api/rooms/${next.roomCode}/join`, { data: { name: 'Jonas' } });
    const res = await request.post(`/api/rooms/${next.roomId}/start`, { data: { playerId: next.playerId } });
    expect(res.ok()).toBe(true);
  };
  const playerNames = async (request: APIRequestContext, roomCode: string) =>
    (await (await request.get(`/api/rooms/${roomCode}`)).json()).players.map((p: { name: string }) => p.name);

  for (const from of ['front page', 'old link'] as const) {
    test(`is offered on the ${from}, and two taps give one player with the same name`, async ({ page, request }) => {
      const { old, next } = await playAgain(request, ['Mette', 'Emil', 'Emil']);
      await comeBack(page, old, from === 'old link' ? `/join/${old.roomCode}` : '/', 2);

      await expect(nextButton(page)).toHaveText(`Deltag i næste spil (${next.roomCode})`);
      await expect(nextButton(page)).toBeInViewport({ ratio: 1 });
      await expect(continueButton(page)).toHaveCount(0);
      await nextButton(page).dblclick();
      await expect(page).toHaveURL('/lobby');
      await expect(page.getByTestId('room-code')).toHaveText(next.roomCode);
      await expect(page.getByText('Spillere (2)')).toBeVisible();
      expect(await playerNames(request, next.roomCode)).toEqual(['Mette', 'Emil 2']);
    });
  }

  test('gives the host their own place back', async ({ page, request }) => {
    const { old, next } = await playAgain(request);
    await comeBack(page, old, '/', 0);
    await nextButton(page).click();
    await expect(page).toHaveURL('/lobby');
    await expect(page.getByText('Venter på spillere... (min. 2)')).toBeVisible();
    expect(await storedPlayer(page)).toBe(next.playerId);
    expect(await playerNames(request, next.roomCode)).toEqual(['Mette']);
  });

  test('is not shown when the next game has started, or to someone who was not in the old one', async ({ page, browser, request }) => {
    const { old, next } = await playAgain(request);
    const stranger = await (await browser.newContext()).newPage();
    await stranger.goto(`/join/${old.roomCode}`);
    await expectNoButton(stranger);
    await stranger.context().close();
    expect(await (await request.get(`/api/rooms/${old.roomCode}`)).text()).not.toContain(next.roomCode);

    await start(request, next);
    await comeBack(page, old);
    await expectNoButton(page);
  });

  test('says so when the next game starts just before, and another game can be created', async ({ page, request }) => {
    const { old, next } = await playAgain(request);
    await comeBack(page, old);
    await expect(nextButton(page)).toBeVisible();
    await start(request, next);

    await nextButton(page).click();
    await expect(page.getByText('Rummet blev ikke fundet eller spillet er allerede i gang.')).toBeVisible();
    await expectNoButton(page);
    await page.getByPlaceholder('Dit navn').fill('Ali');
    await page.getByRole('button', { name: 'Opret spil' }).click();
    await expect(page).toHaveURL('/lobby');
  });

  test('a lost answer is explained, and a new attempt gives one player', async ({ page, request }) => {
    const { old, next } = await playAgain(request);
    await comeBack(page, old);
    await page.route('**/join', async (route) => {
      expect((await route.fetch()).ok()).toBe(true);
      await route.abort();
    });
    await nextButton(page).click();
    await expect(page.getByText('Kunne ikke få forbindelse til spillet. Prøv igen.')).toBeVisible();
    await expect(nextButton(page)).toBeEnabled();

    await page.unrouteAll();
    await nextButton(page).click();
    await expect(page).toHaveURL('/lobby');
    expect(await playerNames(request, next.roomCode)).toEqual(['Mette', 'Ali']);
  });

  test('is found when the network was down at first, and the place is kept', async ({ page, request }) => {
    const { old, next } = await playAgain(request);
    await page.route('**/api/rooms/**', (route) => route.abort());
    await comeBack(page, old);
    await expect(continueButton(page)).toBeVisible();
    await page.unrouteAll();

    await continueButton(page).click();
    await expect(page.getByText('Spillet er slut. Tryk på "Deltag i næste spil" på forsiden.')).toBeVisible();
    await nextButton(page).click();
    await expect(page.getByTestId('room-code')).toHaveText(next.roomCode);
  });

  test('is not shown to a player who left the old game', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'REVEAL');
    for (let step = 0; step < 6; step++) {
      await request.post(`/api/rooms/${game.roomId}/reveal/next`, { data: { playerId: game.playerIds[0], step } });
    }
    await comeBack(page, game, '/reveal');
    await page.getByRole('button', { name: 'Tilbage til start' }).click();
    await expect(page).toHaveURL('/');
    await request.post(`/api/rooms/${game.roomId}/play-again`, { data: { playerId: game.playerIds[0] } });
    await page.reload();
    await expectNoButton(page);
  });
});
