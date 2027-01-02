import { test, expect } from '@playwright/test';

test('two players with the same name can be told apart', async ({ browser }) => {
  const open = async () => (await browser.newContext({ viewport: { width: 390, height: 760 } })).newPage();
  const [host, guest] = await Promise.all([open(), open()]);
  await host.goto('/');
  await host.getByPlaceholder('Dit navn').fill('Emil');
  await host.getByRole('button', { name: 'Opret spil' }).click();
  await expect(host).toHaveURL('/lobby');

  await guest.goto(`/join/${await host.getByTestId('room-code').textContent()}`);
  await guest.getByPlaceholder('Dit navn').fill('Emil');
  await guest.getByRole('button', { name: 'Deltag i spil' }).click();
  for (const page of [host, guest]) {
    await expect(page.getByText('Emil', { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('Emil 2', { exact: true })).toBeVisible();
  }
  await expect(host.getByRole('button', { name: 'Fjern Emil 2' })).toBeVisible();

  await host.getByRole('button', { name: 'Start spillet' }).click();
  await host.getByPlaceholder(/F.eks/).fill('sol');
  await host.getByRole('button', { name: 'Indsend' }).click();
  await expect(host.getByText('Mangler: Emil 2', { exact: true })).toBeVisible({ timeout: 5000 });
  await Promise.all([host, guest].map((p) => p.context().close()));
});
