import { test, expect, type Locator, type Page } from '@playwright/test';
import { openToolMenu, playThroughApi } from './helpers';

test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

const undoButton = (page: Page) => page.getByRole('button', { name: 'Fortryd' });

async function openDrawing(page: Page): Promise<Locator> {
  const request = page.request;
  const game = await playThroughApi(request, ['Mette', 'Ali'], 'ACTIVE');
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
function inkArea(canvas: Locator, [r, g, b]: number[]) {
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
    return { x: (left + right + 1) / 2 / scale, y: (top + bottom + 1) / 2 / scale, size: (right - left + 1) / scale };
  }, [r, g, b]);
}

const BLACK = [0, 0, 0];
const RED = [255, 0, 0];

async function expectUndo(page: Page, enabled: boolean) {
  await openToolMenu(page);
  await expect(undoButton(page)).toBeEnabled({ enabled });
}

test.describe('A tap on the drawing', () => {
  test('makes one dot and one undo step, in the chosen color and size', async ({ page }) => {
    const canvas = await openDrawing(page);
    await page.getByLabel('Vælg farve #FF0000').tap();
    await page.getByLabel('Penselstørrelse').fill('20');
    await page.evaluate(() => {
      const w = window as unknown as { seen: string[] };
      w.seen = [];
      for (const type of ['touchstart', 'mousedown']) document.addEventListener(type, () => w.seen.push(type));
    });

    await canvas.tap({ position: { x: 100, y: 80 } });
    // The phone reported the tap in both ways
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(['touchstart', 'mousedown']);

    const dot = (await inkArea(canvas, RED))!;
    expect(Math.abs(dot.x - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(dot.y - 80)).toBeLessThanOrEqual(1);
    expect(Math.abs(dot.size - 20)).toBeLessThanOrEqual(1);

    await expectUndo(page, true);
    await undoButton(page).tap();
    expect(await inkArea(canvas, RED)).toBeNull();
    await expectUndo(page, false);
    await page.getByRole('button', { name: 'Gendan' }).tap();
    expect(await inkArea(canvas, RED)).toEqual(dot);
  });

  test('is part of the drawing the others see, and does nothing while it is sent', async ({ page }) => {
    const canvas = await openDrawing(page);
    await canvas.click({ position: { x: 100, y: 80 } }); // With a mouse
    const dot = await inkArea(canvas, BLACK);
    expect(dot).not.toBeNull();

    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/drawings/upload', async (route) => {
      await released;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Indsend' }).tap();
    await expect(page.getByRole('button', { name: /Indsender/ })).toBeDisabled();
    await canvas.tap({ position: { x: 200, y: 200 } });
    expect(await inkArea(canvas, BLACK)).toEqual(dot);
    release();
    await expect(page.getByText('Venter på de andre spillere...')).toBeVisible();

    const roomId = await page.evaluate(() => localStorage.getItem('myRoomId'));
    const { chains } = await (await page.request.get(`/api/rooms/${roomId}/reveal`)).json();
    const pixel = await page.evaluate(async (url) => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob());
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      return [...ctx.getImageData(200, 160, 1, 1).data]; // Two image pixels for each screen pixel
    }, chains[0].entries[1].content);
    expect(pixel).toEqual([0, 0, 0, 255]);
  });

  test('with the eraser removes a dot', async ({ page }) => {
    const canvas = await openDrawing(page);
    await canvas.tap({ position: { x: 100, y: 80 } });
    expect(await inkArea(canvas, BLACK)).not.toBeNull();

    await page.getByRole('button', { name: 'Viskelæder' }).tap();
    await canvas.tap({ position: { x: 100, y: 80 } });
    expect(await inkArea(canvas, BLACK)).toBeNull();
    await expectUndo(page, true);
    await undoButton(page).tap();
    expect(await inkArea(canvas, BLACK)).not.toBeNull();
  });

  test('that closes a menu leaves no dot, but a stroke begins right away', async ({ page }) => {
    const canvas = await openDrawing(page);
    await openToolMenu(page);
    await canvas.tap({ position: { x: 60, y: 200 } });
    await expect(undoButton(page)).toHaveCount(0);
    expect(await inkArea(canvas, BLACK)).toBeNull();
    await expectUndo(page, false);

    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 200);
    await page.mouse.up();
    expect((await inkArea(canvas, BLACK))!.size).toBeGreaterThan(55);
    await expectUndo(page, true);
  });

  test('a stroke is one undo step, and a right click draws nothing', async ({ page }) => {
    const canvas = await openDrawing(page);
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 50, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 75, box.y + 100);
    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.up();
    const stroke = (await inkArea(canvas, BLACK))!;
    expect(Math.abs(stroke.y - 97)).toBeLessThanOrEqual(1);
    expect(stroke.size).toBeGreaterThan(50);
    expect(stroke.size).toBeLessThan(60);

    await expectUndo(page, true);
    await undoButton(page).tap();
    expect(await inkArea(canvas, BLACK)).toBeNull();
    await expectUndo(page, false);
    await page.getByText('Tegn:').tap(); // Closes the menu

    await canvas.click({ button: 'right', position: { x: 100, y: 80 } });
    expect(await inkArea(canvas, BLACK)).toBeNull();
  });

  test('a stroke with one finger is one undo step, and a second finger draws nothing', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright can only move fingers on the screen in Chromium');
    const canvas = await openDrawing(page);
    const box = (await canvas.boundingBox())!;
    const at = (x: number, y: number, id: number) => ({ x: box.x + x, y: box.y + y, id });
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

    await touch('touchStart', [at(50, 100, 0)]);
    await touch('touchStart', [at(50, 100, 0), at(200, 250, 1)]);
    await touch('touchMove', [at(100, 100, 0), at(250, 250, 1)]);
    await touch('touchEnd', []);
    const stroke = (await inkArea(canvas, BLACK))!;
    expect(Math.abs(stroke.y - 97)).toBeLessThanOrEqual(1);
    expect(stroke.size).toBeLessThan(60);

    await expectUndo(page, true);
    await undoButton(page).tap();
    expect(await inkArea(canvas, BLACK)).toBeNull();
    await expectUndo(page, false);
  });
});
