import { test, expect, type APIRequestContext, type Page, type Route } from '@playwright/test';
import { playThroughApi } from './helpers';

// These tests wait for the real time limit of 10 seconds
test.describe.configure({ timeout: 90000 });

const names = ['Mette', 'Ali'];

type Game = Awaited<ReturnType<typeof playThroughApi>>;

async function openAs(page: Page, game: Game, player: number, path: string) {
  await page.addInitScript(([roomId, roomCode, playerId, hostId]) => {
    localStorage.setItem('myRoomId', roomId);
    localStorage.setItem('myRoomCode', roomCode);
    localStorage.setItem('myPlayerId', playerId);
    localStorage.setItem('myHostId', hostId);
  }, [game.roomId, game.roomCode, game.playerIds[player], player === 0 ? game.playerIds[0] : '']);
  await page.goto(path);
}

/** Lets the first call hang. The server only receives it if asked to. */
async function hangOnce(page: Page, url: string, { reachesServer = false } = {}) {
  let calls = 0;
  await page.route(url, async (route: Route) => {
    if (++calls > 1) return route.continue();
    if (reachesServer) await route.fetch();
  });
}

async function submitWord(request: APIRequestContext, game: Game, player: number) {
  const playerId = game.playerIds[player];
  const poll = await (await request.get(`/api/rooms/${game.roomId}/poll?playerId=${playerId}`)).json();
  const res = await request.post(`/api/rooms/${game.roomId}/submit`, {
    data: { playerId, chainId: poll.assignment.chainId, round: 0, type: 'WORD', content: 'sol' },
  });
  expect(res.ok()).toBe(true);
}

const words = async (request: APIRequestContext, game: Game) => {
  const { chains } = await (await request.get(`/api/rooms/${game.roomId}/reveal`)).json();
  return chains.map((c: { entries: { content: string }[] }) => c.entries.map((e) => e.content));
};

/** Counts at once, since an assertion that retries would pass when the message disappears by itself. */
const submitErrors = (page: Page) => page.getByText(/Kunne ikke indsende/).count();

test.describe('Calls without an answer', () => {
  test('polling goes on', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'LOBBY');
    await openAs(page, game, 1, '/lobby');
    await expect(page.getByText('Mette')).toBeVisible();

    await hangOnce(page, '**/poll?*');
    await page.waitForRequest('**/poll?*');
    await request.post(`/api/rooms/${game.roomCode}/join`, { data: { name: 'Sofie' } });
    await expect(page.getByText('Sofie')).toBeVisible({ timeout: 15000 });
  });

  test('the front page and "Fortsæt spillet" give an answer and can be tried again', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'ACTIVE');
    await hangOnce(page, `**/api/rooms/${game.roomCode}`);
    await hangOnce(page, '**/rejoin');
    await openAs(page, game, 1, '/');

    const button = page.getByRole('button', { name: /^Fortsæt spillet/ });
    await expect(button).toBeVisible({ timeout: 15000 });
    await button.click();
    await expect(page.getByText('Kunne ikke få forbindelse til spillet. Prøv igen.')).toBeVisible({ timeout: 15000 });
    expect(await page.evaluate(() => localStorage.getItem('myPlayerId'))).toBe(game.playerIds[1]);

    await button.click();
    await expect(page).toHaveURL('/play');
  });

  for (const reachesServer of [false, true]) {
    test(`"Næste" can be pressed again when the call ${reachesServer ? 'arrived' : 'was lost'}`, async ({ page, request }) => {
      const game = await playThroughApi(request, names, 'REVEAL');
      await openAs(page, game, 0, '/reveal');
      await hangOnce(page, '**/reveal/next', { reachesServer });
      const cards = page.locator('.clay-card.animate-fade-slide-in');
      const next = page.getByRole('button', { name: 'Næste' });

      await next.click();
      await expect(page.getByText('Serveren svarer ikke. Prøv igen.')).toBeVisible({ timeout: 15000 });
      await expect(cards).toHaveCount(reachesServer ? 2 : 1);
      await next.click();
      await expect(cards).toHaveCount(reachesServer ? 3 : 2);
    });
  }

  test('an entry that arrived is not sent twice and gives no error', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'ACTIVE');
    await openAs(page, game, 1, '/play');
    // Without polling, only the answer to the second attempt can tell that the word arrived
    let sent = false;
    await page.route('**/poll?*', (route) => (sent ? undefined : route.continue()));
    await hangOnce(page, '**/submit', { reachesServer: true });
    await page.getByPlaceholder(/F.eks/).fill('måne');
    sent = true;
    await page.getByRole('button', { name: 'Indsend' }).click();

    await expect.poll(() => words(request, game)).toEqual([[], ['måne']]);
    await page.waitForRequest('**/submit', { timeout: 15000 });
    await page.unroute('**/poll?*');
    await expect(page.getByText('Venter på de andre spillere...')).toBeVisible({ timeout: 15000 });
    expect(await submitErrors(page)).toBe(0);
    expect(await words(request, game)).toEqual([[], ['måne']]);
  });

  test('a late answer does not lock the next round', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'ACTIVE');
    await submitWord(request, game, 0);
    await openAs(page, game, 1, '/play');
    await hangOnce(page, '**/submit', { reachesServer: true });
    await page.getByPlaceholder(/F.eks/).fill('måne');
    const secondAttempt = page.waitForResponse('**/submit', { timeout: 20000 });
    await page.getByRole('button', { name: 'Indsend' }).click();

    await expect(page.getByText(/Tegn:/)).toBeVisible({ timeout: 8000 });
    await secondAttempt;
    await page.waitForTimeout(3000);
    expect(await submitErrors(page)).toBe(0);
    await page.getByRole('button', { name: 'Indsend' }).click();
    await expect(page.getByText('Venter på de andre spillere...')).toBeVisible();
  });

  test('a late error from the previous round is not shown in the next', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'ACTIVE');
    await submitWord(request, game, 0);
    await openAs(page, game, 1, '/play');
    let attempts = 0;
    await page.route('**/submit', async (route) => {
      await route.fulfill({ status: 500, body: '' });
      attempts++;
    });
    await page.getByPlaceholder(/F.eks/).fill('måne');
    await page.getByRole('button', { name: 'Indsend' }).click();
    await submitWord(request, game, 1); // The round ends while the page is still trying

    await expect(page.getByText(/Tegn:/)).toBeVisible({ timeout: 6000 });
    await expect.poll(() => attempts, { timeout: 15000 }).toBe(4);
    await page.waitForTimeout(500);
    expect(await submitErrors(page)).toBe(0);

    await page.unroute('**/submit');
    await page.getByRole('button', { name: 'Indsend' }).click();
    await expect(page.getByText('Venter på de andre spillere...')).toBeVisible();
  });

  test('"Spil igen" leads to the same room when the first answer was lost', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'REVEAL');
    const hostId = game.playerIds[0];
    for (let step = 0; step < 6; step++) {
      await request.post(`/api/rooms/${game.roomId}/reveal/next`, { data: { playerId: hostId, step } });
    }
    await openAs(page, game, 0, '/reveal');
    await hangOnce(page, '**/play-again', { reachesServer: true });
    const button = page.getByRole('button', { name: 'Spil igen' });

    await button.click();
    await expect(page.getByText('Serveren svarer ikke. Prøv igen.')).toBeVisible({ timeout: 15000 });
    const poll = await (await request.get(`/api/rooms/${game.roomId}/poll?playerId=${game.playerIds[1]}`)).json();
    await button.click();
    await expect(page).toHaveURL('/lobby');
    await expect(page.getByTestId('room-code')).toHaveText(poll.nextRoomCode);
  });

  test('a slow upload is not cut off', async ({ page, request }) => {
    const game = await playThroughApi(request, names, 'ACTIVE');
    await submitWord(request, game, 0);
    await submitWord(request, game, 1);
    await openAs(page, game, 1, '/play');
    let uploads = 0;
    await page.route('**/drawings/upload', async (route) => {
      uploads++;
      await new Promise((resolve) => setTimeout(resolve, 13000));
      await route.continue();
    });

    await page.getByRole('button', { name: 'Indsend' }).click();
    await expect(page.getByText('Venter på de andre spillere...')).toBeVisible({ timeout: 20000 });
    expect(uploads).toBe(1);
  });

  test('a logged in user stays logged in', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('authToken', 'token'));
    await page.route('**/api/auth/me', () => {});
    const gaveUp = page.waitForEvent('requestfailed', { predicate: (r) => r.url().includes('/auth/me'), timeout: 20000 });
    await page.goto('/');
    await gaveUp;
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => localStorage.getItem('authToken'))).toBe('token');
  });
});
