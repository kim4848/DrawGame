import { test, expect, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

test.describe.configure({ timeout: 60000 });

const WAITING = 'Venter på de andre spillere...';
const TYPES = ['WORD', 'DRAW', 'GUESS'];
type Game = Awaited<ReturnType<typeof playThroughApi>>;

async function submitAs(page: Page, game: Game, player: number, round: number) {
  const playerId = game.playerIds[player];
  const poll = await (await page.request.get(`/api/rooms/${game.roomId}/poll?playerId=${playerId}`)).json();
  const res = await page.request.post(`/api/rooms/${game.roomId}/submit`, {
    data: { playerId, chainId: poll.assignment.chainId, round, type: TYPES[round], content: round === 1 ? '(tom tegning)' : 'sol' },
  });
  expect(res.ok()).toBe(true);
}

/** Opens the given round as Ali. Mette does not submit, so the round goes on. */
async function openRound(page: Page, round: number, seconds: number): Promise<Game> {
  const game = await playThroughApi(page.request, ['Mette', 'Ali'], 'LOBBY');
  const start = await page.request.post(`/api/rooms/${game.roomId}/start`, {
    data: { playerId: game.playerIds[0], drawTimer: seconds, guessTimer: seconds },
  });
  expect(start.ok()).toBe(true);
  for (let r = 0; r < round; r++) for (const player of [0, 1]) await submitAs(page, game, player, r);

  await page.addInitScript(([roomId, roomCode, playerId]) => {
    localStorage.setItem('myRoomId', roomId);
    localStorage.setItem('myRoomCode', roomCode);
    localStorage.setItem('myPlayerId', playerId);
    // Counts the messages, since each of them disappears by itself
    const w = window as unknown as { errors: number };
    w.errors = 0;
    new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.addedNodes) {
        if (node.textContent?.includes('Kunne ikke indsende')) w.errors++;
      }
    }).observe(document, { childList: true, subtree: true });
  }, [game.roomId, game.roomCode, game.playerIds[1]]);
  await page.goto('/play');
  await expect(page.getByText(`Runde ${round + 1} af 3`)).toBeVisible();
  return game;
}

const errors = (page: Page) => page.evaluate(() => (window as unknown as { errors: number }).errors);

/** The entries Ali has made, read past the connection of the page. */
async function entriesByAli(page: Page, game: Game) {
  const { chains } = await (await page.request.get(`/api/rooms/${game.roomId}/reveal`)).json();
  return chains.flatMap((c: { entries: { playerName: string; roundNumber: number; content: string }[] }) => c.entries)
    .filter((e: { playerName: string }) => e.playerName === 'Ali');
}

/** Calls made from now on get no answer. Returns a function that makes new calls work again. */
async function hangNetwork(page: Page, { submitArrives = false } = {}) {
  let hanging = true;
  await page.route('**/api/**', async (route) => {
    if (!hanging) return route.continue();
    if (submitArrives && route.request().url().endsWith('/submit')) await route.fetch();
  });
  return () => { hanging = false; };
}

const timeIsUp = (page: Page) => expect(page.getByText('0s', { exact: false }).filter({ hasText: /\b0s/ }).first()).toBeVisible({ timeout: 10000 });

test.describe('When the time runs out without a connection', () => {
  for (const [round, placeholder] of [[0, /F.eks/], [2, 'Skriv dit gæt...']] as const) {
    test(`a ${TYPES[round].toLowerCase()} is sent with the newest text when the network is back`, async ({ page, context }) => {
      const game = await openRound(page, round, 4);
      const input = page.getByPlaceholder(placeholder);
      await input.fill('må');
      await context.setOffline(true);
      await timeIsUp(page);
      await page.waitForTimeout(3000);
      await input.fill('måne');
      await page.waitForTimeout(3000);
      expect(await entriesByAli(page, game)).toHaveLength(round);
      expect(await errors(page)).toBe(0);

      await context.setOffline(false);
      await expect(page.getByText(WAITING)).toBeVisible({ timeout: 15000 });
      expect((await entriesByAli(page, game)).filter((e: { roundNumber: number }) => e.roundNumber === round))
        .toEqual([expect.objectContaining({ content: 'måne' })]);
    });
  }

  for (const pressed of [false, true]) {
    test(`a drawing is sent after the network hung ${pressed ? 'during the upload' : 'with the color picker open'}`, async ({ page }) => {
      const game = await openRound(page, 1, 5);
      const canvas = page.getByRole('img', { name: /Tegneområde/ });
      await page.getByLabel('Penselstørrelse').fill('20');
      await canvas.click({ position: { x: 100, y: 200 } });
      if (!pressed) await page.getByLabel('Vælg tilpasset farve').click();
      const restore = await hangNetwork(page);
      if (pressed) await page.getByRole('button', { name: 'Indsend' }).click();
      const size = await canvas.evaluate((el: HTMLCanvasElement) => [el.width, el.height]);
      await page.waitForTimeout(8000);

      restore();
      await expect(page.getByText(WAITING)).toBeVisible({ timeout: 15000 });
      const [, drawing, ...rest] = await entriesByAli(page, game);
      expect(rest).toEqual([]);
      const sent = await page.evaluate(async (url) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        return { size: [bitmap.width, bitmap.height], pixel: [...ctx.getImageData(100, 200, 1, 1).data] };
      }, drawing.content);
      expect(sent).toEqual({ size, pixel: [0, 0, 0, 255] });
      expect(await errors(page)).toBe(0);
    });
  }

  test('an entry that arrived without an answer is kept as the only one', async ({ page }) => {
    const game = await openRound(page, 0, 5);
    await page.getByPlaceholder(/F.eks/).fill('sol');
    const restore = await hangNetwork(page, { submitArrives: true });
    await page.getByRole('button', { name: 'Indsend' }).click();
    await expect.poll(async () => (await entriesByAli(page, game)).length).toBe(1);
    await page.waitForTimeout(7000);

    restore();
    await expect(page.getByText(WAITING)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(3000);
    expect(await entriesByAli(page, game)).toHaveLength(1);
    expect(await errors(page)).toBe(0);
  });

  test('nothing is sent to the next round when the round has ended', async ({ page, context }) => {
    const game = await openRound(page, 0, 20);
    await page.clock.install();
    await page.getByPlaceholder(/F.eks/).fill('måne');
    await context.setOffline(true);
    await page.clock.runFor(25000);
    await submitAs(page, game, 0, 0);
    await submitAs(page, game, 1, 0); // As the server does for a player who is gone

    await context.setOffline(false);
    await page.clock.runFor(12000);
    await expect(page.getByText(/Tegn:/)).toBeVisible();
    expect((await entriesByAli(page, game)).map((e: { content: string }) => e.content)).toEqual(['sol']);
    expect(await errors(page)).toBe(0);
  });

  test('the error is shown once, and "Indsend" works in the meantime', async ({ page, context }) => {
    const game = await openRound(page, 0, 3);
    await page.getByPlaceholder(/F.eks/).fill('måne');
    let sent = 0;
    await page.route('**/submit', (route) => { sent++; return route.fulfill({ status: 400, body: '{}' }); });
    await expect.poll(() => sent, { timeout: 15000 }).toBeGreaterThanOrEqual(3);
    expect(await errors(page)).toBe(1);

    await context.setOffline(true);
    await expect(page.getByRole('button', { name: 'Indsend', exact: true })).toBeEnabled();
    await page.unroute('**/submit');
    await page.getByRole('button', { name: 'Indsend', exact: true }).click();
    await expect(page.getByRole('button', { name: /Indsender/ })).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText(WAITING)).toBeVisible({ timeout: 15000 });
    expect(await entriesByAli(page, game)).toHaveLength(1);
  });

  test('nothing is retried before the time is up', async ({ page }) => {
    await openRound(page, 0, 60);
    await page.getByPlaceholder(/F.eks/).fill('måne');
    let sent = 0;
    await page.route('**/submit', (route) => { sent++; return route.fulfill({ status: 400, body: '{}' }); });
    await page.getByRole('button', { name: 'Indsend' }).click();
    await expect.poll(() => errors(page)).toBe(1);
    await page.waitForTimeout(6000);
    expect(sent).toBe(1);
  });
});
