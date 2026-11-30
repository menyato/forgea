import { signInAsAdmin } from './admin-session';
import { expect, test } from './fixtures';

/** Boards too wide for the screen scroll left and right, with columns wide enough to read. */
for (const path of ['/admin/production', '/admin/pieces', '/admin/leads'])
  test(`the board at ${path} scrolls left and right`, async ({
    page,
    context,
    baseURL,
  }) => {
    await signInAsAdmin(context, baseURL!);
    if ((page.viewportSize()?.width ?? 0) > 1000)
      await page.setViewportSize({ width: 1100, height: 800 });
    await page.goto(`${path}?view=kanban`);
    const board = page.getByRole('region', { name: 'Columns', exact: true });
    const right = page.getByRole('button', { name: 'Columns to the right' });
    const left = page.getByRole('button', { name: 'Columns to the left' });
    await expect(left).toBeDisabled();
    const first = board.locator('> section').first();
    expect((await first.boundingBox())!.width).toBeGreaterThan(220);
    while (await right.isEnabled()) {
      const from = await board.evaluate((el) => el.scrollLeft);
      await right.click();
      await expect
        .poll(() => board.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(from);
      await page.waitForTimeout(600);
    }
    await expect(board.locator('> section').last()).toBeInViewport();
    await left.click();
    await expect(right).toBeEnabled();
    // The page itself never gets wider than the screen.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  });

test('the settings say whether orders follow their prints and who keeps the fee; Business lists each sale', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  await page.goto('/admin/settings');
  const rules = page.getByRole('region', { name: 'Orders and delivery' });
  await expect(rules.getByLabel('Orders follow their prints')).toBeChecked();
  await expect(
    rules.getByLabel('The delivery company keeps the delivery fee'),
  ).not.toBeChecked();
  await rules.getByRole('button', { name: 'Save orders and delivery' }).click();
  await expect(rules.getByText('Saved', { exact: true })).toBeVisible();
  await page.goto('/admin/insights');
  await expect(
    page.getByRole('heading', { name: 'What the revenue is made of' }),
  ).toBeVisible();
});
