import type { Locator } from '@playwright/test';
import { expect, formPage, test } from './fixtures';
import { finishSignUp } from './mail';
import { cube } from '../../api/prisma/example-models';
import { signInAsAdmin } from './admin-session';

test('the owner adds a product with a 3D model, options and a photo, and a shopper buys it in a colour', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36);
  const name = `Test cube ${tag}`;

  await page.goto('/admin/products/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await expect(page.getByLabel('Web address')).toHaveValue(`test-cube-${tag}`);
  await page
    .getByLabel('Description')
    .fill('A 30 mm calibration cube, printed to order.');

  // Upload an STL: it appears in 3D and is measured.
  await page.getByLabel(/3D model \(STL, GLB or 3MF/).setInputFiles({
    name: 'cube.stl',
    mimeType: 'model/stl',
    buffer: cube(30),
  });
  await page
    .getByRole('button', { name: 'Upload', exact: true })
    .first()
    .click();
  await expect(
    page.getByRole('img', { name: /3D view of Test cube/ }).locator('canvas'),
    // three.js loads lazily, slower while the whole suite runs.
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByText('Size 30 × 30 × 30 mm · volume 27.0 cm³'),
  ).toBeVisible();

  // Grams and hours suggested from the volume and the material's density and speed.
  await page.getByRole('button', { name: 'Use these numbers' }).click();
  await expect(page.getByLabel('Material (g)')).not.toHaveValue('');
  await expect(page.getByLabel('Print time (h)')).not.toHaveValue('');

  // Offer the colours (the seeded Colour option), Black by default.
  await formPage(page, 'Sizes & options');
  await page.getByLabel('Offer Colour', { exact: true }).check();
  // And a photo of it.
  await formPage(page, 'Photos');
  const photos = page.getByRole('region', { name: 'Photos', exact: true });
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 300;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#c87533';
    ctx.fillRect(0, 0, 300, 300);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await photos.getByLabel(/Add a photo/).setInputFiles({
    name: 'cube.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await photos.getByRole('button', { name: 'Upload' }).click();
  await expect(photos.getByRole('img', { name: 'Photo 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);
  // The API prices it as it is edited.
  await formPage(page, 'Price');
  await expect(page.getByText('Sells at', { exact: true })).toBeVisible();

  // In the shop: the 3D view, the colours, the price, and the cart line with the colour.
  await page.goto(`/products/test-cube-${tag}`);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  // The photo takes the model's place; a colour chosen brings the model back to show it.
  const photo = page.getByRole('img', { name: `${name}, photo 1 of 1` });
  const strip = page.getByRole('list', { name: `Views of ${name}` });
  // Where the large view and the strip under it are on the page (however far it is scrolled).
  const boxes = (view: Locator) =>
    Promise.all(
      [view, strip].map((l) =>
        l.evaluate((el) => {
          const { width, height, top } = el.getBoundingClientRect();
          return { width, height, top: Math.round(top + window.scrollY) };
        }),
      ),
    );
  const before = await boxes(
    page.getByRole('img', { name: `3D view of ${name}` }),
  );
  await page.getByRole('button', { name: 'Photo 1' }).click();
  await expect(photo).toBeVisible();
  await expect(page.locator('canvas')).toBeHidden();
  // In the very frame the model had, and nothing under it moves.
  expect(await boxes(photo)).toEqual(before);
  await page.getByText('Forest green').click();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(photo).toBeHidden();
  await expect(page.getByRole('button', { name: '3D view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByText('In your cart.')).toBeVisible();
  await page.goto('/cart');
  // The admin's cart is shared by the desktop and phone runs: find this product's line.
  const line = page.getByRole('article').filter({ hasText: name });
  await expect(line.getByText('Colour: Forest green')).toBeVisible();
});

test('a text option must be filled in, and its price is added', async ({
  page,
}) => {
  await page.goto('/products/cable-clip-set');
  const add = page.getByRole('button', { name: /^Choose / });
  await expect(add).toBeDisabled();
  await page.getByText('Black').click();
  const before = await page.locator('p.text-3xl').textContent();
  await page.getByRole('textbox', { name: 'Name on it' }).fill('Rana');
  await expect(page.getByRole('button', { name: 'Add to cart' })).toBeEnabled();
  await expect(page.locator('p.text-3xl')).not.toHaveText(before ?? '');
});

test('breadcrumbs lead back to the list as it was left', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  await page.goto('/admin/orders?filter=&sort=total&order=asc');
  await page
    .getByRole('table')
    .getByRole('link', { name: /^FG-/ })
    .first()
    .click();
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByText(/^FG-/)).toBeVisible();
  await crumbs.getByRole('link', { name: 'Orders' }).click();
  // The same filters and sort, not the default list.
  await expect(page).toHaveURL(
    /\/admin\/orders\?filter=&sort=total&order=asc$/,
  );
  await expect(page.getByRole('link', { name: /^Remove filter/ })).toBeHidden();
  await expect(
    page.getByRole('columnheader', { name: /Total/ }),
  ).toHaveAttribute('aria-sort', 'ascending');
  // The record steps through the list it was opened from.
  await page
    .getByRole('table')
    .getByRole('link', { name: /^FG-/ })
    .first()
    .click();
  await expect(page.getByRole('navigation', { name: 'Records' })).toContainText(
    /^1 \//,
  );
  // Every dashboard page leads back to the dashboard.
  await page.goto('/admin/materials');
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Dashboard' })
    .click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('an audit entry opens with what it recorded, and leads to its record', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  // Order status changes (every journey makes some): each names its order.
  await page.goto('/admin/audit?q=order.status.change');
  await page
    .getByRole('table', { name: 'Audit log' })
    // A row's link (the header's is the sort).
    .locator('tbody a')
    .first()
    .click();
  await expect(page).toHaveURL(/\/admin\/audit\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole('heading', { name: 'order.status.change', level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recorded' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Records' })).toContainText(
    /^1 \//,
  );
  await page
    .getByRole('region', { name: 'Entry' })
    .getByRole('link', { name: /^[0-9a-f-]{36}$/ })
    .click();
  await expect(page).toHaveURL(/\/admin\/orders\/[0-9a-f-]{36}$/);
});

test('customers cannot open the dashboard', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin/);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Name (optional)').fill('Curious');
  await page.getByLabel('Email').fill(`curious-${Date.now()}@example.com`);
  await page.getByLabel('Password').fill('correct-horse-battery-9');
  await page.getByRole('button', { name: 'Create account' }).click();
  await finishSignUp(page);
  await expect(
    page.getByRole('heading', { name: 'Not allowed' }),
  ).toBeVisible();
});

test('a studio-only product can never be shown in the shop', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  await page.goto('/admin/products/new');
  const visible = page.getByLabel('Visible in the shop');
  await expect(visible).toBeChecked();
  await page.getByLabel('Studio only (never sold)').check();
  await expect(visible).not.toBeChecked();
  await expect(visible).toBeDisabled();
  await page.getByLabel('Studio only (never sold)').uncheck();
  await expect(visible).toBeChecked();
});
