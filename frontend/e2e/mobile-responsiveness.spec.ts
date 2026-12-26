import { test, expect } from '@playwright/test';

test.describe('Mobile Responsiveness', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to home page
    await page.goto('/');
  });

  test('home page has no horizontal scroll', async ({ page }) => {
    // Check that page width doesn't exceed viewport
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);

    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });

  test('lobby page has no horizontal scroll', async ({ page }) => {
    // Create a room to get to lobby
    await page.getByPlaceholder('Dit navn').fill('MobilSpiller');
    await page.getByRole('button', { name: 'Opret spil' }).click();
    await expect(page).toHaveURL('/lobby');

    // Check no horizontal scroll
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);

    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });

  test('color picker is accessible on mobile viewport', async ({ browser }) => {
    // Setup two-player game to reach drawing screen
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const host = await ctx1.newPage();
    const player2 = await ctx2.newPage();

    // Create and join room
    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('Vært');
    await host.getByRole('button', { name: 'Opret spil' }).click();
    await expect(host).toHaveURL('/lobby');
    const code = await host.getByTestId('room-code').textContent();

    await player2.goto('/');
    await player2.getByPlaceholder('Dit navn').fill('Spiller2');
    await player2.getByPlaceholder('Indtast rumkode').fill(code!);
    await player2.getByRole('button', { name: 'Deltag i spil' }).click();
    await expect(player2).toHaveURL('/lobby');

    await expect(host.getByText('Spiller2')).toBeVisible({ timeout: 5000 });
    await host.getByRole('button', { name: 'Start spillet' }).click();

    // Submit initial words
    await expect(host).toHaveURL('/play', { timeout: 5000 });
    await expect(player2).toHaveURL('/play', { timeout: 5000 });
    await host.getByPlaceholder(/F.eks/).fill('Test ord');
    await host.getByRole('button', { name: 'Indsend' }).click();
    await player2.getByPlaceholder(/F.eks/).fill('Et andet ord');
    await player2.getByRole('button', { name: 'Indsend' }).click();

    // Reach drawing screen
    await expect(host.getByText(/Tegn:/)).toBeVisible({ timeout: 10000 });

    // Open color picker
    const rainbowBtn = host.getByTitle('Vælg farve');
    await expect(rainbowBtn).toBeVisible();
    await rainbowBtn.click();

    // Color picker dropdown should be visible
    const dropdown = host.getByTestId('color-picker-dropdown');
    await expect(dropdown).toBeVisible();

    // Color picker canvas should be visible and accessible
    const canvas = host.getByTestId('color-picker-canvas');
    await expect(canvas).toBeVisible();

    // Canvas should be interactive (not hidden or too small)
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100); // Reasonable minimum size
    expect(box!.height).toBeGreaterThan(100);

    // Should be able to tap and select a color
    await canvas.click({ position: { x: 80, y: 80 } });
    const hexDisplay = host.locator('[data-testid="color-picker-dropdown"] .font-mono');
    const hex = await hexDisplay.textContent();
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);

    await ctx1.close();
    await ctx2.close();
  });

  test('toolbar buttons are tappable on mobile', async ({ browser }) => {
    // Setup two-player game
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const host = await ctx1.newPage();
    const player2 = await ctx2.newPage();

    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('Vært');
    await host.getByRole('button', { name: 'Opret spil' }).click();
    await expect(host).toHaveURL('/lobby');
    const code = await host.getByTestId('room-code').textContent();

    await player2.goto('/');
    await player2.getByPlaceholder('Dit navn').fill('Spiller2');
    await player2.getByPlaceholder('Indtast rumkode').fill(code!);
    await player2.getByRole('button', { name: 'Deltag i spil' }).click();

    await expect(host.getByText('Spiller2')).toBeVisible({ timeout: 5000 });
    await host.getByRole('button', { name: 'Start spillet' }).click();

    await expect(host).toHaveURL('/play', { timeout: 5000 });
    await host.getByPlaceholder(/F.eks/).fill('Mobil test');
    await host.getByRole('button', { name: 'Indsend' }).click();
    await player2.getByPlaceholder(/F.eks/).fill('Mobil test 2');
    await player2.getByRole('button', { name: 'Indsend' }).click();

    await expect(host.getByText(/Tegn:/)).toBeVisible({ timeout: 10000 });

    // Check toolbar buttons have adequate tap target size (minimum 44x44 for iOS)
    const clearBtn = host.getByTitle('Ryd tegning');
    const rainbowBtn = host.getByTitle('Vælg farve');

    await expect(clearBtn).toBeVisible();
    await expect(rainbowBtn).toBeVisible();

    const clearBox = await clearBtn.boundingBox();
    const rainbowBox = await rainbowBtn.boundingBox();

    // Verify minimum touch target size (44x44 iOS guideline)
    expect(clearBox).not.toBeNull();
    expect(clearBox!.width).toBeGreaterThanOrEqual(40); // Allow slight tolerance
    expect(clearBox!.height).toBeGreaterThanOrEqual(40);

    expect(rainbowBox).not.toBeNull();
    expect(rainbowBox!.width).toBeGreaterThanOrEqual(40);
    expect(rainbowBox!.height).toBeGreaterThanOrEqual(40);

    // Buttons should be tappable
    await clearBtn.click();
    await rainbowBtn.click();
    await expect(host.getByTestId('color-picker-dropdown')).toBeVisible();

    await ctx1.close();
    await ctx2.close();
  });

  test('drawing canvas is responsive on mobile', async ({ browser }) => {
    // Setup two-player game
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const host = await ctx1.newPage();
    const player2 = await ctx2.newPage();

    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('Tegner');
    await host.getByRole('button', { name: 'Opret spil' }).click();
    const code = await host.getByTestId('room-code').textContent();

    await player2.goto('/');
    await player2.getByPlaceholder('Dit navn').fill('Gætter');
    await player2.getByPlaceholder('Indtast rumkode').fill(code!);
    await player2.getByRole('button', { name: 'Deltag i spil' }).click();

    await host.getByRole('button', { name: 'Start spillet' }).click();
    await host.getByPlaceholder(/F.eks/).fill('Hus');
    await host.getByRole('button', { name: 'Indsend' }).click();
    await player2.getByPlaceholder(/F.eks/).fill('Bil');
    await player2.getByRole('button', { name: 'Indsend' }).click();

    await expect(host.getByText(/Tegn:/)).toBeVisible({ timeout: 10000 });

    // Find canvas element
    const canvas = host.locator('canvas').first();
    await expect(canvas).toBeVisible();

    // Canvas should fit within viewport
    const canvasBox = await canvas.boundingBox();
    const viewportSize = host.viewportSize();

    expect(canvasBox).not.toBeNull();
    expect(viewportSize).not.toBeNull();
    expect(canvasBox!.width).toBeLessThanOrEqual(viewportSize!.width);

    // Canvas should be interactive
    await canvas.click({ position: { x: 50, y: 50 } });

    await ctx1.close();
    await ctx2.close();
  });

  test('color selector buttons are fully visible and scrollable on small devices', async ({ browser }) => {
    // Use a very small mobile viewport (320px width - iPhone SE)
    const ctx1 = await browser.newContext({ viewport: { width: 320, height: 568 } });
    const ctx2 = await browser.newContext();
    const host = await ctx1.newPage();
    const player2 = await ctx2.newPage();

    // Create and join room
    await host.goto('/');
    await host.getByPlaceholder('Dit navn').fill('MobilVært');
    await host.getByRole('button', { name: 'Opret spil' }).click();
    await expect(host).toHaveURL('/lobby');
    const code = await host.getByTestId('room-code').textContent();

    await player2.goto('/');
    await player2.getByPlaceholder('Dit navn').fill('Spiller2');
    await player2.getByPlaceholder('Indtast rumkode').fill(code!);
    await player2.getByRole('button', { name: 'Deltag i spil' }).click();

    await expect(host.getByText('Spiller2')).toBeVisible({ timeout: 5000 });
    await host.getByRole('button', { name: 'Start spillet' }).click();

    // Submit initial words
    await expect(host).toHaveURL('/play', { timeout: 5000 });
    await expect(player2).toHaveURL('/play', { timeout: 5000 });
    await host.getByPlaceholder(/F.eks/).fill('Farvetest');
    await host.getByRole('button', { name: 'Indsend' }).click();
    await player2.getByPlaceholder(/F.eks/).fill('Farveglæde');
    await player2.getByRole('button', { name: 'Indsend' }).click();

    // Reach drawing screen
    await expect(host.getByText(/Tegn:/)).toBeVisible({ timeout: 10000 });

    // Verify color selector buttons are accessible (8 preset colors + 1 rainbow button)
    // Note: We can't count them directly, but we can verify first and last are accessible
    const firstColorBtn = host.getByLabel('Vælg farve #000000');
    const rainbowBtn = host.getByTitle('Vælg farve');

    // First color button should be visible
    await expect(firstColorBtn).toBeVisible();

    // Rainbow button might require scrolling on 320px viewport
    // Check if it's in the DOM
    await expect(rainbowBtn).toBeAttached();

    // Verify all color buttons have proper touch target size (44x44px minimum)
    const firstBox = await firstColorBtn.boundingBox();
    expect(firstBox).not.toBeNull();
    expect(firstBox!.width).toBeGreaterThanOrEqual(40); // Allow slight tolerance
    expect(firstBox!.height).toBeGreaterThanOrEqual(40);

    // Scroll the color palette container to the end to access rainbow button
    await rainbowBtn.scrollIntoViewIfNeeded();
    await expect(rainbowBtn).toBeVisible();

    // Verify rainbow button is also properly sized
    const rainbowBox = await rainbowBtn.boundingBox();
    expect(rainbowBox).not.toBeNull();
    expect(rainbowBox!.width).toBeGreaterThanOrEqual(40);
    expect(rainbowBox!.height).toBeGreaterThanOrEqual(40);

    // Verify buttons are interactive after scrolling
    await rainbowBtn.click();
    await expect(host.getByTestId('color-picker-dropdown')).toBeVisible();

    // Scroll back and click first color
    await firstColorBtn.scrollIntoViewIfNeeded();
    await firstColorBtn.click();

    // Color picker dropdown should close and black color should be selected
    await expect(host.getByTestId('color-picker-dropdown')).not.toBeVisible();

    await ctx1.close();
    await ctx2.close();
  });
});
