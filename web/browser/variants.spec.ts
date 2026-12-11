import { bambuThreeMf } from '../../api/test/three-mf-file';
import { signInAsAdmin } from './admin-session';
import { expect, formPage, test } from './fixtures';

test.skip(({ isMobile }) => isMobile, 'Back-office flow: one run is enough');

test('the owner adds a variant with its own material and sliced file; the shop offers it as a version', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(`crash: ${e.message}`));
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const name = `Variant piece ${tag}`;

  await page.goto('/admin/products/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Description').fill('A piece in two versions.');
  await page.getByLabel(/3D model \(STL, GLB or 3MF/).setInputFiles({
    name: 'piece.gcode.3mf',
    mimeType: 'model/3mf',
    buffer: bambuThreeMf({ sliced: true }),
  });
  await page
    .getByRole('button', { name: 'Upload', exact: true })
    .first()
    .click();
  await expect(page.getByLabel('Material (g)')).toHaveValue('12.5', {
    timeout: 20_000,
  });

  // A variant: its name, its material, its own sliced file read at once.
  await formPage(page, 'Sizes & options');
  await page.getByLabel('New variant').fill('All PETG');
  await page.getByRole('button', { name: 'Add the variant' }).click();
  const card = page.getByRole('group', { name: 'Variant All PETG' });
  await card
    .getByLabel('Material', { exact: true })
    .selectOption({ label: 'PETG' });
  await card.getByLabel('Its own sliced file (.gcode.3mf)').setInputFiles({
    name: 'petg.gcode.3mf',
    mimeType: 'model/3mf',
    buffer: bambuThreeMf({ sliced: true, types: ['PETG', 'PETG'] }),
  });
  await card.getByRole('button', { name: 'Add the file' }).click();
  // Read in place: the page keeps everything typed so far.
  await expect(card.getByText(/Its sliced file:/)).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(name);
  await expect(card.getByLabel('Grams')).toHaveValue('12.50');

  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/, {
    timeout: 20_000,
  });
  // Saved as a variant, with its file.
  await formPage(page, 'Sizes & options');
  await expect(
    page
      .getByRole('group', { name: 'Variant All PETG' })
      .getByText(/Its sliced file:/),
  ).toBeVisible();

  // The shop offers it by name, as a version.
  const slug = new URL(
    (await page
      .getByRole('link', { name: 'View in the shop' })
      .getAttribute('href')) ?? '',
    baseURL,
  ).pathname;
  await formPage(page, 'General');
  await page.getByLabel('Visible in the shop').check();
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(
    page.locator('p[aria-live="polite"]').getByText('Saved', { exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  await page.goto(slug);
  await expect(page.getByText('Version').first()).toBeVisible();
  await expect(page.getByText(/All PETG · /).first()).toBeVisible();
  expect(faults).toEqual([]);
});
