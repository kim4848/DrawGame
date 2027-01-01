import { test, expect, type Page, type APIRequestContext } from '@playwright/test';

const WITHIN = { timeout: 5000 };

interface Game {
  roomId: string;
  code: string;
  playerIds: string[];
}

/** Creates and starts a game through the API. The first name is the host. */
async function startGame(request: APIRequestContext, names: string[]): Promise<Game> {
  const created = await (await request.post('/api/rooms', { data: { name: names[0] } })).json();
  const playerIds: string[] = [created.playerId];
  for (const name of names.slice(1)) {
    const joined = await request.post(`/api/rooms/${created.roomCode}/join`, { data: { name } });
    expect(joined.ok()).toBe(true);
    playerIds.push((await joined.json()).playerId);
  }
  const started = await request.post(`/api/rooms/${created.roomId}/start`, {
    data: { playerId: playerIds[0], drawTimer: 90, guessTimer: 90 },
  });
  expect(started.ok()).toBe(true);
  return { roomId: created.roomId, code: created.roomCode, playerIds };
}

/** Opens the game in the browser as the host. */
async function openAsHost(page: Page, game: Game) {
  await page.addInitScript(({ roomId, code, playerIds }) => {
    localStorage.setItem('myRoomId', roomId);
    localStorage.setItem('myRoomCode', code);
    localStorage.setItem('myPlayerId', playerIds[0]);
    localStorage.setItem('myHostId', playerIds[0]);
  }, game);
  await page.goto('/play');
}

/** Submits the current round for a player who is not open in a browser. */
async function submitAs(request: APIRequestContext, { roomId }: Game, playerId: string) {
  const poll = await (await request.get(`/api/rooms/${roomId}/poll?playerId=${playerId}`)).json();
  const submitted = await request.post(`/api/rooms/${roomId}/submit`, {
    data: {
      playerId,
      chainId: poll.assignment.chainId,
      round: poll.currentRound,
      type: poll.roundType,
      content: 'sol',
    },
  });
  expect(submitted.ok()).toBe(true);
}

async function submitWord(page: Page) {
  await page.getByPlaceholder(/F.eks/).fill('sol');
  await page.getByRole('button', { name: 'Indsend' }).click();
}

test.describe('Waiting screen', () => {
  test('names exactly the players who have not submitted, in all round types', async ({ page, request }) => {
    const game = await startGame(request, ['Mette', 'Ali', 'Sofie']);
    const [, ali, sofie] = game.playerIds;
    const missing = page.getByText(/^Mangler:/);
    await openAsHost(page, game);

    const expectNamesToDisappear = async () => {
      await expect(missing).toHaveText('Mangler: Ali, Sofie', WITHIN);
      await submitAs(request, game, ali);
      await expect(missing).toHaveText('Mangler: Sofie', WITHIN);
      await submitAs(request, game, sofie);
    };

    await submitWord(page);
    await expectNamesToDisappear();

    await expect(page.getByText(/Tegn:/)).toBeVisible(WITHIN);
    await expect(missing).toHaveCount(0);
    await page.getByRole('button', { name: 'Indsend' }).click();
    await expectNamesToDisappear();

    await expect(page.getByPlaceholder('Skriv dit gæt...')).toBeVisible(WITHIN);
    await page.getByPlaceholder('Skriv dit gæt...').fill('en sol');
    await page.getByRole('button', { name: 'Indsend' }).click();
    await expectNamesToDisappear();
  });

  test('shows no empty list when everyone has submitted', async ({ page, request }) => {
    const game = await startGame(request, ['Mette', 'Ali']);
    // The server moves on at once, so this state only shows if a poll lands in between
    await page.route('**/poll?*', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.hasSubmitted = true;
      for (const player of body.players) player.hasSubmitted = true;
      await route.fulfill({ response, json: body });
    });
    await openAsHost(page, game);

    await expect(page.getByText('Venter på de andre spillere...')).toBeVisible(WITHIN);
    await expect(page.getByText('Runde 1 af 3')).toBeVisible();
    await expect(page.getByText(/Mangler/)).toHaveCount(0);
  });

  test('fits twelve long names on a phone', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    // 20 wide characters without spaces is the hardest name to wrap
    const names = Array.from({ length: 12 }, (_, i) => `${String.fromCharCode(65 + i)}${'W'.repeat(19)}`);
    const game = await startGame(request, names);
    await openAsHost(page, game);
    await submitWord(page);

    const missing = page.getByText(/^Mangler:/);
    await expect(missing).toHaveText(`Mangler: ${names.slice(1).join(', ')}`, WITHIN);

    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth).toBeLessThanOrEqual(390);
    // Text that is cut off would not make the page wider
    const text = await missing.evaluate((el) => ({ content: el.scrollWidth, box: el.clientWidth }));
    expect(text.content).toBeLessThanOrEqual(text.box);
    await page.screenshot({ path: test.info().outputPath('twelve-names.png') });
  });
});
