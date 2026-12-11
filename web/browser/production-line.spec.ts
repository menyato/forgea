import { signInAsAdmin } from './admin-session';
import { expect, formPage, test } from './fixtures';

test.skip(({ isMobile }) => isMobile, 'One run is enough');

/** A product made in two prints: each on the line, one printed before, until it is whole. */
test('a piece made in two prints goes along the production line, part by part', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36);
  const name = `Lamp ${tag}`;
  await page.goto('/admin/products/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Description').fill('A lamp: its base and its shade.');
  await formPage(page, 'Printing');
  await page.getByLabel('Material (g)').fill('1');
  await page.getByLabel('Print time (h)').fill('1');
  const prints = page.getByRole('region', { name: 'Prints it is made in' });
  for (const [i, part] of [
    ['Base', '60', '3'],
    ['Shade', '40', '1.5'],
  ].entries()) {
    await prints.getByRole('button', { name: 'Add a print' }).click();
    await prints.getByLabel(`Print ${i + 1}`, { exact: true }).fill(part[0]!);
    await prints.getByLabel('Grams').nth(i).fill(part[1]!);
    await prints.getByLabel('Hours').nth(i).fill(part[2]!);
  }
  await prints.getByRole('button', { name: /^Use their total/ }).click();
  await expect(page.getByLabel('Material (g)')).toHaveValue('100.0');
  await formPage(page, 'Sizes & options');
  await page.getByLabel('Offer Colour', { exact: true }).check();
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;

  // Started for the studio: on the line, whole, nothing taken yet.
  await page.goto(`/admin/stock/print?product=${id}`);
  await page.getByLabel('How many').fill('1');
  await page.getByLabel('Still printing').check();
  const shelf = page.getByLabel('Keep them on the shelf to sell');
  if (await shelf.isChecked()) await shelf.uncheck();
  await page.getByRole('button', { name: 'Take it off the shelf' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.goto('/admin/production/line');
  const line = page.getByRole('article').filter({ hasText: name });
  await expect(line.getByText('0 of 2 done')).toBeVisible();
  const todo = line.getByRole('region', { name: 'To print' });
  const done = line.getByRole('region', { name: 'Done' });
  // The base was printed before and is recorded already.
  const base = todo.locator('div').filter({ hasText: /^Base/ }).first();
  await base.getByRole('button', { name: 'Done' }).click();
  await base.getByLabel('Its filament is recorded already').check();
  await base.getByRole('button', { name: 'It is done' }).click();
  await expect(done.getByText('Base')).toBeVisible();
  await expect(line.getByText('1 of 2 done')).toBeVisible();
  await todo.getByRole('button', { name: 'Start' }).click();
  const printing = line.getByRole('region', { name: 'Printing' });
  await expect(printing.getByText('Shade')).toBeVisible();
  // Where it is shows it whole, with what is left.
  await page.goto('/admin/pieces');
  await expect(page.getByText('Shade: printing').first()).toBeVisible();
  await page.goto('/admin/production/line');
  await printing.getByRole('button', { name: 'Done' }).click();
  await printing.getByRole('button', { name: 'It is done' }).click();
  // Whole: off the line.
  await expect(line).toHaveCount(0);
});
