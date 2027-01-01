import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** On small screens undo, redo and clear are in an overflow menu, which closes after each choice. */
export async function openToolMenu(page: Page) {
  const menuButton = page.getByRole('button', { name: 'Flere værktøjer' });
  if (await menuButton.isVisible() && await menuButton.getAttribute('aria-expanded') === 'false') {
    await menuButton.click();
  }
}

/** The clear button has different labels in the desktop toolbar and the mobile menu. */
export const clearButton = (page: Page) => page.getByRole('button', { name: /^Ryd (canvas|alt)$/ });

const ENTRY_TYPES = ['WORD', 'DRAW', 'GUESS', 'DRAW', 'GUESS'];

/** Brings a game to the given status through the API, for tests that are not about playing it. */
export async function playThroughApi(
  request: APIRequestContext,
  names: string[],
  until: 'LOBBY' | 'ACTIVE' | 'REVEAL',
) {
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
  const game = { roomId: room.roomId as string, roomCode: room.roomCode as string, playerIds };
  if (until === 'LOBBY') return game;

  await post(`/api/rooms/${room.roomId}/start`, { playerId: room.playerId });
  if (until === 'ACTIVE') return game;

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
  return game;
}
