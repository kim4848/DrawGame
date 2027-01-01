import { test, expect } from '@playwright/test';

test('both news dots have a contrast of at least 3:1 against white', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lastSeenNews', '1'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu, der er nyheder' }).click();
  const dots = page.getByTestId('news-dot');
  await expect(dots).toHaveCount(2);

  const contrasts = await dots.evaluateAll((elements) => elements.map((el) => {
    const [r, g, b] = getComputedStyle(el).backgroundColor.match(/\d+/g)!.map((v) => {
      const c = Number(v) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
  }));
  for (const contrast of contrasts) expect(contrast).toBeGreaterThanOrEqual(3);
});
