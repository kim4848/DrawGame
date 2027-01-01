import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

const ENTRY_TYPES = ['WORD', 'DRAW', 'GUESS', 'DRAW', 'GUESS'];

/** Plays a whole game through the API, since these tests are only about the reveal. */
async function playToReveal(request: APIRequestContext, names: string[]) {
  const post = async (url: string, data: object) => {
    const res = await request.post(url, { data });
    expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
    return res.json();
  };

  const room = await post('/api/rooms', { name: names[0] });
  const playerIds: string[] = [room.playerId];
  for (const name of names.slice(1)) {
    playerIds.push((await post(`/api/rooms/${room.roomCode}/join`, { name })).playerId);
  }
  await post(`/api/rooms/${room.roomId}/start`, { playerId: room.playerId });

  for (let round = 0; round <= names.length; round++) {
    for (const playerId of playerIds) {
      const poll = await (await request.get(`/api/rooms/${room.roomId}/poll?playerId=${playerId}`)).json();
      await post(`/api/rooms/${room.roomId}/submit`, {
        playerId,
        chainId: poll.assignment.chainId,
        round,
        type: ENTRY_TYPES[round],
        content: ENTRY_TYPES[round] === 'DRAW' ? '(tom tegning)' : `tekst ${round}`,
      });
    }
  }
  return { roomId: room.roomId as string, roomCode: room.roomCode as string, playerIds };
}

async function openReveal(browser: Browser, names: string[]) {
  const request = (await browser.newContext()).request;
  const game = await playToReveal(request, names);
  const pages = await Promise.all(game.playerIds.map(async (playerId, i) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
    await context.addInitScript(([roomId, roomCode, id, hostId]) => {
      if (localStorage.getItem('myRoomId')) return;
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', roomCode);
      localStorage.setItem('myPlayerId', id);
      localStorage.setItem('myHostId', hostId);
    }, [game.roomId, game.roomCode, playerId, i === 0 ? playerId : '']);
    const page = await context.newPage();
    await page.goto('/reveal');
    await expect(page.getByText(`Kæde 1 af ${names.length}`)).toBeVisible();
    return page;
  }));
  return { pages, closeAll: () => Promise.all(pages.map((p) => p.context().close())) };
}

const cards = (page: Page) => page.locator('.clay-card.animate-fade-slide-in');
const nextButton = (page: Page) => page.getByRole('button', { name: /^(Næste|Næste kæde|Se resultat)$/ });

async function expectCard(page: Page, names: string[], chain: number, card: number) {
  await expect(page.getByText(`Kæde ${chain + 1} af ${names.length} — startet af ${names[chain]}`)).toBeVisible({ timeout: 5000 });
  await expect(cards(page)).toHaveCount(card + 1, { timeout: 5000 });
}

test.describe('Shared reveal', () => {
  test('all four players follow the host to the end and into the next game', async ({ browser }) => {
    test.setTimeout(150000); // Twenty cards, each waiting for the other players to poll
    const names = ['Mette', 'Jonas', 'Sofie', 'Ali'];
    const cardsPerChain = names.length + 1;
    const { pages, closeAll } = await openReveal(browser, names);
    const [host, ...others] = pages;

    for (let chain = 0; chain < names.length; chain++) {
      for (let card = 0; card < cardsPerChain; card++) {
        await Promise.all(pages.map((p) => expectCard(p, names, chain, card)));
        for (const p of others) {
          await expect(nextButton(p)).toHaveCount(0);
          await expect(p.getByText('Værten bladrer for alle.')).toBeInViewport();
        }
        await expect(host.getByRole('button', { name: 'Spil igen' })).toHaveCount(0);
        for (const p of pages) {
          await expect(p.getByRole('button', { name: 'Del kæde' })).toHaveCount(card === cardsPerChain - 1 ? 1 : 0);
        }
        await nextButton(host).click();
      }
    }

    for (const p of others) await expect(p.getByText(/Venter på at værten/)).toBeVisible({ timeout: 5000 });
    await host.getByRole('button', { name: 'Spil igen' }).click();
    for (const p of pages) await expect(p).toHaveURL('/lobby', { timeout: 15000 });

    // Everyone keeps following the new game
    for (const p of pages) {
      for (const name of names) await expect(p.getByText(name, { exact: true })).toBeVisible({ timeout: 10000 });
    }
    await host.getByRole('button', { name: 'Start spillet' }).click();
    for (const p of pages) await expect(p).toHaveURL('/play', { timeout: 10000 });

    await closeAll();
  });

  test('reloading keeps the shared card, and a double press moves one card', async ({ browser }) => {
    const names = ['Mette', 'Jonas'];
    const { pages: [host, other], closeAll } = await openReveal(browser, names);

    await nextButton(host).dblclick();
    await expectCard(host, names, 0, 1);
    await expectCard(other, names, 0, 1);

    for (const p of [host, other]) {
      await p.reload();
      await expectCard(p, names, 0, 1);
    }

    await closeAll();
  });

  test('the others can turn the cards when the host is gone', async ({ browser }) => {
    test.slow(); // The host only counts as gone after 30s
    const names = ['Mette', 'Jonas', 'Sofie'];
    const { pages: [host, jonas, sofie], closeAll } = await openReveal(browser, names);

    await host.goto('about:blank');
    await expect(nextButton(jonas)).toBeVisible({ timeout: 45000 });
    await nextButton(jonas).click();
    await expectCard(jonas, names, 0, 1);
    await expectCard(sofie, names, 0, 1);

    await host.goto('/reveal');
    await expectCard(host, names, 0, 1);
    await expect(nextButton(jonas)).toHaveCount(0, { timeout: 5000 });

    await closeAll();
  });
});
