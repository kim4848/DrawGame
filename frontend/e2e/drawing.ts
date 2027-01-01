import { expect, type Locator, type Page } from '@playwright/test';
import { openToolMenu, playThroughApi } from './helpers';

export const undoButton = (page: Page) => page.getByRole('button', { name: 'Fortryd' });

export async function openDrawing(page: Page, drawTimer = 90): Promise<Locator> {
  const request = page.request;
  const game = await playThroughApi(request, ['Mette', 'Ali'], 'LOBBY');
  const start = await request.post(`/api/rooms/${game.roomId}/start`, {
    data: { playerId: game.playerIds[0], drawTimer, guessTimer: 30 },
  });
  expect(start.ok()).toBe(true);
  for (const playerId of game.playerIds) {
    const poll = await (await request.get(`/api/rooms/${game.roomId}/poll?playerId=${playerId}`)).json();
    const res = await request.post(`/api/rooms/${game.roomId}/submit`, {
      data: { playerId, chainId: poll.assignment.chainId, round: 0, type: 'WORD', content: 'kat' },
    });
    expect(res.ok()).toBe(true);
  }
  await page.addInitScript(([roomId, roomCode, playerId]) => {
    localStorage.setItem('myRoomId', roomId);
    localStorage.setItem('myRoomCode', roomCode);
    localStorage.setItem('myPlayerId', playerId);
  }, [game.roomId, game.roomCode, game.playerIds[0]]);
  await page.goto('/play');
  const canvas = page.getByRole('img', { name: 'Tegneområde for: kat' });
  await expect(canvas).toBeVisible();
  return canvas;
}

/** The area with the given color, in CSS pixels from the corner of the canvas. */
export function inkArea(canvas: Locator, [r, g, b]: number[]) {
  return canvas.evaluate((el: HTMLCanvasElement, [r, g, b]) => {
    const { data, width, height } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== r || data[i + 1] !== g || data[i + 2] !== b) continue;
      const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    }
    if (right < 0) return null;
    const scale = width / el.clientWidth;
    return { x: (left + right + 1) / 2 / scale, y: (top + bottom + 1) / 2 / scale, size: (right - left + 1) / scale, height: (bottom - top + 1) / scale };
  }, [r, g, b]);
}

export const BLACK = [0, 0, 0];
export const RED = [255, 0, 0];

export async function expectUndo(page: Page, enabled: boolean) {
  await openToolMenu(page);
  await expect(undoButton(page)).toBeEnabled({ enabled });
}
