import type { Page } from '@playwright/test';

/** On small screens undo, redo and clear are in an overflow menu, which closes after each choice. */
export async function openToolMenu(page: Page) {
  const menuButton = page.getByRole('button', { name: 'Flere værktøjer' });
  if (await menuButton.isVisible() && await menuButton.getAttribute('aria-expanded') === 'false') {
    await menuButton.click();
  }
}

/** The clear button has different labels in the desktop toolbar and the mobile menu. */
export const clearButton = (page: Page) => page.getByRole('button', { name: /^Ryd (canvas|alt)$/ });
