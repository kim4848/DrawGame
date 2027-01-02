import { test, expect } from '@playwright/test';
import { playThroughApi } from './helpers';

for (const width of [320, 390]) {
  test(`names in the dialog can be read on a screen that is ${width} wide`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 568 });
    const names = ['W'.repeat(20), 'Nora Nørgaard-Ågesen'];
    const game = await playThroughApi(request, ['Mette', ...names], 'LOBBY');
    await page.addInitScript(([roomId, roomCode, id]) => {
      localStorage.setItem('myRoomId', roomId);
      localStorage.setItem('myRoomCode', roomCode);
      localStorage.setItem('myPlayerId', id);
      localStorage.setItem('myHostId', id);
    }, [game.roomId, game.roomCode, game.playerIds[0]]);
    await page.goto('/lobby');

    for (const name of names) {
      await page.getByRole('button', { name: `Fjern ${name}` }).click();
      const heading = page.getByRole('heading', { name: `Fjern ${name}?` });
      await expect(heading).toBeVisible();
      const text = await heading.evaluate((el) => {
        // How many lines each word takes up
        const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
        const lines = [...node.textContent!.matchAll(/[^\s-]+/g)].map((word) => {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          return new Set([...range.getClientRects()].map((r) => r.top)).size;
        });
        return { content: el.scrollWidth, box: el.clientWidth, lines };
      });
      expect(text.content).toBeLessThanOrEqual(text.box);
      if (name.includes(' ')) expect(new Set(text.lines)).toEqual(new Set([1]));
      for (const button of ['Annuller', 'Fjern']) {
        await expect(page.getByRole('button', { name: button, exact: true })).toBeInViewport({ ratio: 1 });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: test.info().outputPath(`${name.length}-${name[0]}.png`) });
      await page.getByRole('button', { name: 'Annuller' }).click();
      await expect(heading).toHaveCount(0);
    }
  });
}
