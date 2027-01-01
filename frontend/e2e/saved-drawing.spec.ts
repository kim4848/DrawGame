import { test, expect, type Page } from '@playwright/test';
import { BLACK, expectUndo, inkArea, openDrawing, undoButton } from './drawing';
import { clearButton, openToolMenu, playThroughApi } from './helpers';

test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

const canvasOf = (page: Page) => page.getByRole('img', { name: /Tegneområde/ });
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('savedDrawing'));
const WAITING = 'Venter på de andre spillere...';

async function stroke(page: Page, y: number) {
  const box = (await canvasOf(page).boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + y);
  await page.mouse.up();
}

/** The height of the ink in the drawing that the others get to see, as a share of the whole drawing. */
async function sentInkHeight(page: Page) {
  const { roomId, playerId } = await page.evaluate(() => ({
    roomId: localStorage.getItem('myRoomId'), playerId: localStorage.getItem('myPlayerId'),
  }));
  const poll = await (await page.request.get(`/api/rooms/${roomId}/poll?playerId=${playerId}`)).json();
  const name = poll.players.find((p: { id: string }) => p.id === playerId).name;
  const { chains } = await (await page.request.get(`/api/rooms/${roomId}/reveal`)).json();
  const url = chains.find((c: { originPlayerName: string }) => c.originPlayerName === name).entries[1].content;
  return page.evaluate(async (src) => {
    const image = await createImageBitmap(await (await fetch(src)).blob());
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    const rows: number[] = [];
    for (let i = 0; i < data.length; i += 4) if (data[i] === 0) rows.push(Math.floor(i / 4 / image.width));
    return rows.length ? (rows[rows.length - 1] - rows[0]) / image.height : 0;
  }, url);
}

test.describe('A saved drawing', () => {
  test('is there after a reload right after a stroke, and the others see all of it', async ({ page }) => {
    const canvas = await openDrawing(page);
    await canvas.tap({ position: { x: 100, y: 60 } });
    await stroke(page, 100);
    const before = await inkArea(canvas, BLACK);
    await page.reload();
    await expect.poll(() => inkArea(canvas, BLACK)).toEqual(before);
    await expectUndo(page, false);
    await page.getByText('Tegn:').tap(); // Closes the menu

    await stroke(page, 250);
    const all = (await inkArea(canvas, BLACK))!;
    expect(all.height).toBeGreaterThan(180);
    // A new tab, as when the old one was closed
    const tab = await page.context().newPage();
    await page.close({ runBeforeUnload: false });
    await tab.goto('/play');
    await expect.poll(() => inkArea(canvasOf(tab), BLACK)).toEqual(all);

    await tab.getByRole('button', { name: 'Indsend' }).tap();
    await expect(tab.getByText(WAITING)).toBeVisible();
    await expect.poll(() => saved(tab)).toBeNull();
    const canvasHeight = await sentInkHeight(tab);
    expect(canvasHeight).toBeGreaterThan(0.25);
  });

  test('is submitted when the time runs out after a reload', async ({ page }) => {
    const canvas = await openDrawing(page, 4);
    await stroke(page, 60);
    await stroke(page, 200);
    await page.reload();
    await expect(canvas).toBeVisible();
    await expect(page.getByText(WAITING)).toBeVisible({ timeout: 15000 });
    expect(await sentInkHeight(page)).toBeGreaterThan(0.2);
    await expect.poll(() => saved(page)).toBeNull();
  });

  test('does not bring back what was undone or cleared', async ({ page }) => {
    const canvas = await openDrawing(page);
    await stroke(page, 100);
    const one = await inkArea(canvas, BLACK);
    await stroke(page, 200);
    await openToolMenu(page);
    await undoButton(page).tap();
    await page.reload();
    await expect.poll(() => inkArea(canvas, BLACK)).toEqual(one);

    await openToolMenu(page);
    await clearButton(page).tap();
    await page.reload();
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(500);
    expect(await inkArea(canvas, BLACK)).toBeNull();
  });

  test('is not shown to another player in the same browser', async ({ page }) => {
    const canvas = await openDrawing(page);
    await stroke(page, 100);
    await expect.poll(() => saved(page)).not.toBeNull();
    const other = await page.evaluate(async () => {
      const [roomId, me] = [localStorage.getItem('myRoomId'), localStorage.getItem('myPlayerId')];
      const poll = await (await fetch(`/api/rooms/${roomId}/poll?playerId=${me}`)).json();
      return poll.players.find((p: { id: string }) => p.id !== me).id;
    });
    await page.addInitScript((id) => localStorage.setItem('myPlayerId', id), other);
    await page.reload();
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(500);
    expect(await inkArea(canvas, BLACK)).toBeNull();
    expect(await saved(page)).toBeNull();
  });

  test('is deleted when the round has moved on, and not shown in the next drawing round', async ({ page }) => {
    const names = ['Mette', 'Ali', 'Sofie'];
    const game = await playThroughApi(page.request, names, 'ACTIVE');
    const submitAll = async (round: number, type: string) => {
      for (const playerId of game.playerIds) {
        const poll = await (await page.request.get(`/api/rooms/${game.roomId}/poll?playerId=${playerId}`)).json();
        const res = await page.request.post(`/api/rooms/${game.roomId}/submit`, {
          data: { playerId, chainId: poll.assignment.chainId, round, type, content: type === 'DRAW' ? '(tom tegning)' : 'sol' },
        });
        expect(res.ok()).toBe(true);
      }
    };
    await submitAll(0, 'WORD');
    await page.addInitScript(([roomId, roomCode, playerId]) => {
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', roomCode);
      localStorage.setItem('myPlayerId', playerId);
    }, [game.roomId, game.roomCode, game.playerIds[0]]);
    await page.goto('/play');
    await stroke(page, 100);
    await expect.poll(() => saved(page)).not.toBeNull();

    // The page is gone for the rest of the round and all of the next
    const old = await saved(page);
    await page.route('**/poll?*', (route) => route.abort());
    await submitAll(1, 'DRAW');
    await submitAll(2, 'GUESS');
    expect(await saved(page)).toBe(old);
    await page.unroute('**/poll?*');
    await expect(page.getByText('Runde 4 af 4')).toBeVisible({ timeout: 15000 });
    await expect.poll(() => saved(page)).toBeNull();
    expect(await inkArea(canvasOf(page), BLACK)).toBeNull();
  });

  test('is whole and not stretched when the screen was turned', async ({ page }) => {
    const canvas = await openDrawing(page);
    await page.getByLabel('Penselstørrelse').fill('20');
    await canvas.tap({ position: { x: 180, y: 120 } });
    await expect.poll(() => saved(page)).not.toBeNull();
    const before = (await inkArea(canvas, BLACK))!;
    await page.setViewportSize({ width: 760, height: 390 });
    await page.reload();
    await expect.poll(() => inkArea(canvas, BLACK)).not.toBeNull();
    const after = (await inkArea(canvas, BLACK))!;
    expect(Math.abs(after.size - after.height)).toBeLessThanOrEqual(1.5);
    expect(after.size).toBeLessThan(before.size);

    // Drawn on top and turned back: still one round dot, and nothing is cut off
    await page.setViewportSize({ width: 390, height: 760 });
    await page.reload();
    await expect.poll(() => inkArea(canvas, BLACK)).not.toBeNull();
    const back = (await inkArea(canvas, BLACK))!;
    expect(Math.abs(back.size - back.height)).toBeLessThanOrEqual(1.5);
  });

  test('is not needed: drawing works when nothing can be stored', async ({ page }) => {
    await page.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'savedDrawing') throw new DOMException('Full', 'QuotaExceededError');
        setItem.call(this, key, value);
      };
    });
    const failures: string[] = [];
    page.on('pageerror', (e) => failures.push(e.message));
    const canvas = await openDrawing(page);
    await stroke(page, 100);
    await stroke(page, 200);
    expect((await inkArea(canvas, BLACK))!.height).toBeGreaterThan(90);
    await page.getByRole('button', { name: 'Indsend' }).tap();
    await expect(page.getByText(WAITING)).toBeVisible();
    expect(await sentInkHeight(page)).toBeGreaterThan(0.1);
    expect(failures).toEqual([]);
  });
});
