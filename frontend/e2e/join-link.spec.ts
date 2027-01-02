import { test, expect, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

test.use({ viewport: { width: 390, height: 760 } });

const TOO_LATE = 'Rummet blev ikke fundet eller spillet er allerede i gang.';
const otherGame = (page: Page) => page.getByRole('link', { name: 'Opret eller find et andet spil' });
const codeField = (page: Page) => page.getByPlaceholder('Indtast rumkode');

async function expectEmptyFrontPage(page: Page) {
  await expect(page).toHaveURL('/');
  await expect(codeField(page)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Opret spil' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Find spil' })).toBeVisible();
  await expect(otherGame(page)).toHaveCount(0);
}

test.describe('A link to a game that cannot be joined', () => {
  for (const state of ['started', 'over', 'unknown'] as const) {
    test(`leads on to another game when the room is ${state}`, async ({ page, request }) => {
      let code = 'XXXXXX';
      if (state !== 'unknown') {
        const game = await playThroughApi(request, ['Mette', 'Ali'], state === 'over' ? 'REVEAL' : 'ACTIVE');
        code = game.roomCode;
        if (state === 'over') {
          const res = await request.post(`/api/rooms/${game.roomId}/done`, { data: { playerId: game.playerIds[0] } });
          expect(res.ok()).toBe(true);
        }
      }
      await page.goto(`/join/${code}`);
      await page.getByPlaceholder('Dit navn').fill('Jonas');
      await page.getByRole('button', { name: 'Deltag i spil' }).click();
      await expect(page.getByText(TOO_LATE)).toBeVisible();

      await otherGame(page).click();
      await expectEmptyFrontPage(page);

      // Back on the link the code is there again, and it is not left behind afterwards
      await page.goBack();
      await expect(codeField(page)).toHaveValue(code);
      await otherGame(page).click();
      await expectEmptyFrontPage(page);

      const other = await playThroughApi(request, ['Sofie'], 'LOBBY');
      await page.getByPlaceholder('Dit navn').fill('Jonas');
      await codeField(page).fill(other.roomCode);
      await page.getByRole('button', { name: 'Deltag i spil' }).click();
      await expect(page).toHaveURL('/lobby');
      await expect(page.getByTestId('room-code')).toHaveText(other.roomCode);
    });
  }

  test('leads on when the next game started just before the player pressed', async ({ page, request }) => {
    const old = await playThroughApi(request, ['Mette', 'Ali'], 'REVEAL');
    const host = { playerId: old.playerIds[0] };
    for (let step = 0; step < 6; step++) {
      await request.post(`/api/rooms/${old.roomId}/reveal/next`, { data: { ...host, step } });
    }
    const next = await (await request.post(`/api/rooms/${old.roomId}/play-again`, { data: host })).json();
    await page.addInitScript(([roomId, roomCode, playerId]) => {
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', roomCode);
      localStorage.setItem('myPlayerId', playerId);
      localStorage.setItem('myHostId', '');
    }, [old.roomId, old.roomCode, old.playerIds[1]]);
    await page.goto(`/join/${old.roomCode}`);
    const nextButton = page.getByRole('button', { name: /^Deltag i næste spil/ });
    await expect(nextButton).toBeVisible();

    await request.post(`/api/rooms/${next.roomCode}/join`, { data: { name: 'Jonas' } });
    expect((await request.post(`/api/rooms/${next.roomId}/start`, { data: { playerId: next.playerId } })).ok()).toBe(true);
    await nextButton.click();
    await expect(page.getByText(TOO_LATE)).toBeVisible();

    await otherGame(page).click();
    await expectEmptyFrontPage(page);
  });
});

test('a link to an open room works as before', async ({ page, request }) => {
  const game = await playThroughApi(request, ['Mette'], 'LOBBY');
  await page.goto(`/join/${game.roomCode.toLowerCase()}`);
  await expect(codeField(page)).toHaveValue(game.roomCode);
  await expect(otherGame(page)).toBeVisible();
  expect((await otherGame(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByPlaceholder('Dit navn').fill('Ali');
  await page.screenshot({ path: test.info().outputPath('link.png'), fullPage: true });
  await page.getByRole('button', { name: 'Deltag i spil' }).click();
  await expect(page).toHaveURL('/lobby');
  await expect(page.getByTestId('room-code')).toHaveText(game.roomCode);
});
