import { test, expect, type Page } from '@playwright/test';
import { playThroughApi } from './helpers';

/** Lets the next join reach the server, but loses the answer. Returns the ids that were sent. */
async function loseFirstAnswer(page: Page) {
  const ids: string[] = [];
  await page.route('**/api/rooms/*/join', async (route) => {
    ids.push(route.request().postDataJSON().playerId);
    if (ids.length > 1) return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    return route.abort();
  });
  return ids;
}

async function playerNames(page: Page, code: string) {
  const room = await (await page.request.get(`/api/rooms/${code}`)).json();
  return room.players.map((p: { name: string }) => p.name);
}

test.describe('Joining again after a lost answer', () => {
  test('from the front page joins once, and another room gets a new id', async ({ page, request }) => {
    const first = await playThroughApi(request, ['Mette'], 'LOBBY');
    const second = await playThroughApi(request, ['Sofie'], 'LOBBY');
    const ids = await loseFirstAnswer(page);
    const join = page.getByRole('button', { name: 'Deltag i spil' });

    await page.goto('/');
    await page.getByPlaceholder('Dit navn').fill('Jonas');
    await page.getByPlaceholder('Indtast rumkode').fill(first.roomCode);
    await join.click();
    await expect.poll(() => ids.length).toBe(1);
    await expect(join).toBeEnabled();
    await expect(page).toHaveURL('/');

    await join.click();
    await expect(page).toHaveURL('/lobby');
    expect(ids[1]).toBe(ids[0]);
    expect(await playerNames(page, first.roomCode)).toEqual(['Mette', 'Jonas']);

    await page.goto('/');
    await page.getByPlaceholder('Dit navn').fill('Jonas');
    await page.getByPlaceholder('Indtast rumkode').fill(second.roomCode);
    await join.click();
    await expect(page).toHaveURL('/lobby');
    expect(ids[2]).not.toBe(ids[0]);
    expect(await playerNames(page, second.roomCode)).toEqual(['Sofie', 'Jonas']);
  });

  test('from the list of public games joins once', async ({ page, request }) => {
    const room = await (await request.post('/api/rooms', {
      data: { name: 'Mette', isPublic: true, minPlayers: 2, maxPlayers: 8 },
    })).json();
    const ids = await loseFirstAnswer(page);

    await page.goto('/find-spil');
    await page.getByPlaceholder('Dit navn').fill('Jonas');
    const join = page.locator('.clay-card').filter({ hasText: room.roomCode }).getByRole('button', { name: 'Deltag' });
    await join.click();
    await expect.poll(() => ids.length).toBe(1);
    await expect(join).toBeEnabled();
    await join.click();

    await expect(page).toHaveURL('/lobby');
    expect(ids[1]).toBe(ids[0]);
    expect(await playerNames(page, room.roomCode)).toEqual(['Mette', 'Jonas']);
  });
});
