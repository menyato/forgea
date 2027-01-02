import { expect, type Page, test } from '@playwright/test';

/** What a page must be in Arabic: turned right to left, and no wider than the screen. */
async function expectArabic(page: Page) {
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(html).toHaveAttribute('dir', 'rtl');
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(over, `${page.url()} is wider than the screen`).toBeLessThanOrEqual(0);
}

test('a visitor switches the shop to Arabic and back', async ({ page }) => {
  await page.goto('/shop?q=Phone%20stand');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await page.getByRole('button', { name: 'العربية' }).click();

  // The same page, in Arabic, and so are the next ones.
  await expect(page).toHaveURL(/\/shop\?q=Phone%20stand$/);
  await expect(page.getByRole('heading', { name: 'المتجر' })).toBeVisible();
  await expectArabic(page);
  await page
    .getByRole('link', { name: 'Phone stand', exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/products\/phone-stand$/);
  await expect(page.getByLabel('الكمية')).toBeVisible();
  await expectArabic(page);

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByLabel('Quantity')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test.describe('with a browser in Arabic', () => {
  test.use({ locale: 'ar-LB' });

  test('every public page opens in Arabic and fits the screen', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    for (const path of [
      '/',
      '/shop',
      '/design',
      '/custom',
      '/contact',
      '/showcase',
      '/cart',
      '/privacy',
      '/sign-in',
      '/register',
      '/forgot-password',
      '/products/phone-stand',
      '/no-such-page',
    ]) {
      await page.goto(path);
      await expectArabic(page);
      // The test shop's own products have no Arabic name: they show in English.
      if (!path.startsWith('/products/') && path !== '/no-such-page')
        await expect(page).toHaveTitle(/[\u0600-\u06ff]/);
    }
    expect(problems).toEqual([]);
  });

  test('a refused form says why in Arabic', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByLabel('البريد الإلكتروني').fill('nobody@example.com');
    await page.getByLabel('كلمة السر').fill('not the password');
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'البريد أو كلمة السر غير صحيحة',
    );
  });
});
