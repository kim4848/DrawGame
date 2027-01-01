import { test, expect, type Browser, type Page } from '@playwright/test';

// Names, waiting screen and shared reveal tested together, with every player in their own browser.
const WITHIN = { timeout: 5000 };

interface Player {
  name: string;
  page: Page;
}

/** Creates and starts a game through the API and opens it for every player. The first name is the host. */
async function openGame(browser: Browser, names: string[]): Promise<Player[]> {
  const { request } = await browser.newContext();
  const post = async (url: string, data: object) => {
    const res = await request.post(url, { data });
    expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const room = await post('/api/rooms', { name: names[0] });
  const ids: string[] = [room.playerId];
  for (const name of names.slice(1)) ids.push((await post(`/api/rooms/${room.roomCode}/join`, { name })).playerId);
  await post(`/api/rooms/${room.roomId}/start`, { playerId: ids[0], drawTimer: 90, guessTimer: 90 });

  return Promise.all(names.map(async (name, i) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
    await context.addInitScript(([roomId, code, id, hostId]) => {
      if (localStorage.getItem('myRoomId')) return;
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', code);
      localStorage.setItem('myPlayerId', id);
      localStorage.setItem('myHostId', hostId);
    }, [room.roomId, room.roomCode, ids[i], i === 0 ? ids[0] : '']);
    const page = await context.newPage();
    await page.goto('/play');
    return { name, page };
  }));
}

async function submitRound({ page }: Player, round: number) {
  if (round === 0) await page.getByPlaceholder(/F.eks/).fill('sol');
  else if (round % 2 === 0) await page.getByPlaceholder('Skriv dit gæt...').fill('en sol');
  else await expect(page.getByText(/Tegn:/)).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: 'Indsend' }).click();
}

/** Plays all rounds. In each round the players submit one at a time and the first one watches the list shrink. */
async function playRounds(players: Player[]) {
  const [first, ...rest] = players;
  const missing = first.page.getByText(/^Mangler:/);
  for (let round = 0; round <= players.length; round++) {
    await submitRound(first, round);
    for (let done = 0; done < rest.length; done++) {
      const expected = rest.slice(done).map((p) => p.name).sort();
      await expect.poll(async () => (await missing.textContent(WITHIN))!.replace('Mangler: ', '').split(', ').sort(), WITHIN)
        .toEqual(expected);
      await submitRound(rest[done], round);
    }
  }
  await Promise.all(players.map((p) => expect(p.page).toHaveURL('/reveal', { timeout: 10000 })));
}

const nextButton = (page: Page) => page.getByRole('button', { name: /^(Næste|Næste kæde|Se resultat)$/ });

/** Checks which card a player sees, counted from 0 across all chains. */
async function expectStep({ page }: Player, playerCount: number, step: number) {
  const cards = playerCount + 1;
  await expect(page.getByText(`Kæde ${Math.floor(step / cards) + 1} af ${playerCount}`)).toBeVisible(WITHIN);
  await expect(page.locator('.clay-card.animate-fade-slide-in')).toHaveCount((step % cards) + 1, WITHIN);
}

const closeAll = (players: Player[]) => Promise.all(players.map((p) => p.page.context().close()));

test.describe('Whole game', () => {
  test('two games in a row with names, shared reveal and a reload', async ({ browser }) => {
    test.setTimeout(240000); // Two full games where every round waits for polling
    const players = await openGame(browser, ['Mette', 'Ali', 'Sofie']);
    const [host, ali] = players;
    const lastStep = 3 * 4;

    await playRounds(players);
    for (let step = 0; step < lastStep; step++) {
      await Promise.all(players.map((p) => expectStep(p, 3, step)));
      if (step === 5) {
        await ali.page.reload();
        await expectStep(ali, 3, step);
      }
      await nextButton(host.page).click();
    }

    // The end screen also survives a reload, for the host and the others
    await Promise.all([host, ali].map((p) => p.page.reload()));
    await expect(ali.page.getByText(/Venter på at værten/)).toBeVisible(WITHIN);
    await host.page.getByRole('button', { name: 'Spil igen' }).click();
    await Promise.all(players.map((p) => expect(p.page).toHaveURL('/lobby', { timeout: 15000 })));

    const start = host.page.getByRole('button', { name: 'Start spillet' });
    for (const p of players) await expect(host.page.getByText(p.name, { exact: false }).first()).toBeVisible(WITHIN);
    await start.click();
    await Promise.all(players.map((p) => expect(p.page).toHaveURL('/play', { timeout: 10000 })));

    // The position from the first reveal must not carry over
    await playRounds(players);
    await Promise.all(players.map((p) => expectStep(p, 3, 0)));
    await nextButton(host.page).click();
    await Promise.all(players.map((p) => expectStep(p, 3, 1)));

    await closeAll(players);
  });

  test('two players take over at the same time, and the host gets control back', async ({ browser }) => {
    test.setTimeout(150000); // The host only counts as gone after 30s
    const players = await openGame(browser, ['Mette', 'Ali', 'Sofie']);
    const [host, ali, sofie] = players;
    await playRounds(players);

    await host.page.goto('about:blank');
    await Promise.all([ali, sofie].map((p) => expect(nextButton(p.page)).toBeVisible({ timeout: 45000 })));
    await Promise.all([ali, sofie].map((p) => nextButton(p.page).click()));
    await Promise.all([ali, sofie].map((p) => expectStep(p, 3, 1)));

    await host.page.goto('/reveal');
    await expectStep(host, 3, 1);
    for (const p of [ali, sofie]) {
      await expect(nextButton(p.page)).toHaveCount(0, WITHIN);
      await expect(p.page.getByText('Værten bladrer for alle.')).toBeVisible();
    }
    await nextButton(host.page).click();
    await Promise.all(players.map((p) => expectStep(p, 3, 2)));

    await closeAll(players);
  });

  test('a press that fails shows a Danish error, and the next press works', async ({ browser }) => {
    const players = await openGame(browser, ['Mette', 'Ali']);
    const [host, ali] = players;
    await playRounds(players);

    await host.page.route('**/reveal/next', (route) => route.abort());
    await nextButton(host.page).click();
    await expect(host.page.getByText('Kunne ikke vise næste kort. Prøv igen.')).toBeVisible(WITHIN);
    await expectStep(host, 2, 0);

    await host.page.unroute('**/reveal/next');
    await nextButton(host.page).click();
    await Promise.all([host, ali].map((p) => expectStep(p, 2, 1)));

    await closeAll(players);
  });
});
