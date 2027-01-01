import { test, expect } from '@playwright/test';
import { playThroughApi } from './helpers';

// The server receives every entry, but the phone never gets the first answer
test('a whole game where the answer to every entry is lost', async ({ page, request }) => {
  test.setTimeout(120000); // Each lost answer takes the time limit of 10 seconds
  const game = await playThroughApi(request, ['Mette', 'Ali'], 'ACTIVE');
  const [mette, ali] = game.playerIds;
  await page.addInitScript(([roomId, roomCode, playerId]) => {
    localStorage.setItem('myRoomId', roomId);
    localStorage.setItem('myRoomCode', roomCode);
    localStorage.setItem('myPlayerId', playerId);
    const seen = window as unknown as { sawError: boolean };
    seen.sawError = false;
    new MutationObserver(() => {
      if (document.body?.textContent?.includes('Kunne ikke indsende')) seen.sawError = true;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, [game.roomId, game.roomCode, ali]);

  const answers: Record<number, number[]> = {};
  await page.route('**/submit', async (route) => {
    const { round } = route.request().postDataJSON();
    const response = await route.fetch();
    (answers[round] ??= []).push(response.status());
    if (answers[round].length > 1) await route.fulfill({ response });
  });
  await page.goto('/play');

  const types = ['WORD', 'DRAW', 'GUESS'];
  for (let round = 0; round < 3; round++) {
    // Mette is done first, so the round changes as soon as Ali's entry arrives
    const getPoll = async () => (await request.get(`/api/rooms/${game.roomId}/poll?playerId=${mette}`)).json();
    await expect.poll(async () => (await getPoll()).currentRound).toBe(round);
    const poll = await getPoll();
    await request.post(`/api/rooms/${game.roomId}/submit`, {
      data: { playerId: mette, chainId: poll.assignment.chainId, round, type: types[round], content: round === 1 ? '(tom tegning)' : `mette ${round}` },
    });

    if (round === 0) await page.getByPlaceholder(/F.eks/).fill('ali 0');
    if (round === 1) await expect(page.getByText(/Tegn:/)).toBeVisible({ timeout: 8000 });
    if (round === 2) await page.getByPlaceholder('Skriv dit gæt...').fill('ali 2', { timeout: 8000 });
    await page.getByRole('button', { name: 'Indsend' }).click();
  }

  await expect(page).toHaveURL('/reveal', { timeout: 8000 });
  await expect.poll(() => answers, { timeout: 20000 }).toEqual({ 0: [200, 400], 1: [200, 400], 2: [200, 400] });
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { sawError: boolean }).sawError)).toBe(false);

  const { chains } = await (await request.get(`/api/rooms/${game.roomId}/reveal`)).json();
  const texts = chains.map((c: { entries: { type: string; content: string }[] }) => c.entries.map((e) => (e.type === 'DRAW' ? 'DRAW' : e.content)));
  expect(texts).toEqual([['mette 0', 'DRAW', 'ali 2'], ['ali 0', 'DRAW', 'mette 2']]);
});

test('the group stays together when the host loses the answer to play again', async ({ browser, request }) => {
  test.setTimeout(90000); // The lost answer takes the time limit of 10 seconds
  const names = ['Mette', 'Ali', 'Sofie'];
  const game = await playThroughApi(request, names, 'REVEAL');
  for (let step = 0; step < 12; step++) {
    await request.post(`/api/rooms/${game.roomId}/reveal/next`, { data: { playerId: game.playerIds[0], step } });
  }
  const pages = await Promise.all(game.playerIds.map(async (id, i) => {
    const context = await browser.newContext();
    await context.addInitScript(([roomId, roomCode, playerId, hostId]) => {
      if (localStorage.getItem('myRoomId')) return;
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', roomCode);
      localStorage.setItem('myPlayerId', playerId);
      localStorage.setItem('myHostId', hostId);
    }, [game.roomId, game.roomCode, id, i === 0 ? id : '']);
    const page = await context.newPage();
    await page.goto('/reveal');
    return page;
  }));
  const [host, ...others] = pages;

  let calls = 0;
  await host.route('**/play-again', async (route) => {
    const response = await route.fetch();
    if (++calls > 1) await route.fulfill({ response });
  });
  const again = host.getByRole('button', { name: 'Spil igen' });
  await again.click();
  await Promise.all(others.map((p) => expect(p).toHaveURL('/lobby', { timeout: 10000 })));
  await expect(again).toBeEnabled({ timeout: 15000 });
  await again.click();
  await expect(host).toHaveURL('/lobby');

  for (const name of names) await expect(host.getByText(name, { exact: true })).toBeVisible({ timeout: 10000 });
  await host.getByRole('button', { name: 'Start spillet' }).click();
  await Promise.all(pages.map((p) => expect(p).toHaveURL('/play', { timeout: 10000 })));
  await Promise.all(pages.map((p) => p.context().close()));
});
