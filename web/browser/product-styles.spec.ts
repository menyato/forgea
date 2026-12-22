import type { CatalogFile } from '@forgea/types';
import { bambuThreeMf } from '../../api/test/three-mf-file';
import { signInAsAdmin } from './admin-session';
import { expect, test } from './fixtures';

/** Two styles of one figure, as Figurine Maker writes them, on colours of their own. */
function figures(tag: string): CatalogFile {
  const group = `Figure colours ${tag}`;
  const swatches = {
    White: '#f5f5f5',
    Red: '#aa2222',
    Copper: '#b87333',
    Black: '#1c1c1c',
  };
  const size = { x: '5.0', y: '4.0', z: '7.0' };
  const figure = (label: string) => ({
    slug: `figure-${label.toLowerCase()}-${tag}`,
    name: `Figure ${label} ${tag}`,
    description: 'A figure in the colours you pick.',
    category: null,
    material: 'PLA',
    grams: '12.5',
    printHours: '1.5',
    isCustom: false,
    designer: null,
    active: true,
    model: {
      name: 'figure.3mf',
      base64: bambuThreeMf({ sliced: false }).toString('base64'),
    },
    images: [],
    options: [],
    size,
    sizes: [
      {
        label: 'Colour',
        size,
        grams: '12.5',
        printHours: '1.5',
        default: true,
        finish: 'AS_CHOSEN' as const,
      },
      {
        label: 'White, to paint',
        size,
        grams: '6',
        printHours: '0.5',
        default: false,
        finish: 'ONE_COLOUR' as const,
        finishColour: 'White',
      },
    ],
    colours: [
      {
        colour: 'Red',
        hex: '#aa2222',
        grams: '10.25',
        part: 'Hair',
        startsAs: 'Red',
      },
      {
        colour: 'Copper',
        hex: '#b87333',
        grams: '2.25',
        part: 'Clothes',
        startsAs: 'Red',
      },
    ],
    partColourGroup: group,
    maxColours: 2,
    family: { name: `Figure ${tag}`, group: 'Boy', label },
  });
  return {
    format: 'forgea-catalog',
    version: 1,
    materials: [],
    categories: [],
    optionGroups: [
      {
        name: group,
        kind: 'CHOICE',
        maxLength: null,
        textExtraPrice: '0',
        sortOrder: 90,
        active: true,
        values: Object.entries(swatches).map(([label, swatchHex], i) => ({
          label,
          swatchHex,
          gramsMultiplier: '1',
          hoursMultiplier: '1',
          extraPrice: '0',
          material: null,
          sortOrder: i,
          active: true,
        })),
      },
    ],
    products: [figure('Curly'), figure('Short')],
  };
}

test('a figure comes in styles, colours and a white version, all from one catalogue file', async ({
  page,
  context,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  await page.goto('/admin/catalog');
  await page.locator('input[type=file][name=file]').setInputFiles({
    name: 'figures.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(figures(tag))),
  });
  await page.getByRole('button', { name: /^Import/ }).click();
  await expect(page.getByText(/^Imported\. Added/)).toBeVisible({
    timeout: 30_000,
  });

  // The shop shows the figure once; its hair is chosen on its page.
  const name = `Boy figure ${tag}`;
  await page.goto(`/shop?q=${encodeURIComponent(tag)}`);
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('2 styles to choose from: Curly, Short.');
  await cards.getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`figure-curly-${tag}$`));
  const part = (name: string) => page.getByRole('group', { name, exact: true });
  const colour = (name: string, label: string) =>
    part(name).locator('label').filter({ hasText: label });
  const styles = page.getByRole('navigation', { name: 'Style' });
  await expect(styles.getByRole('link', { name: 'Curly' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  // Two colours in the piece: a third is greyed out until two parts share one.
  await colour('Hair', 'Black').click();
  await expect(colour('Clothes', 'Copper').getByRole('radio')).toBeEnabled();
  await colour('Clothes', 'Copper').click();
  await expect(colour('Hair', 'Black').getByRole('radio')).toBeChecked();

  // The other style opens in the colours picked.
  await styles.getByRole('link', { name: 'Short' }).click();
  await expect(page).toHaveURL(new RegExp(`figure-short-${tag}$`));
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(styles.getByRole('link', { name: 'Short' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(colour('Hair', 'Black').getByRole('radio')).toBeChecked();
  await expect(colour('Clothes', 'Copper').getByRole('radio')).toBeChecked();
  const price = page.locator('p.text-3xl');
  const inColour = await price.textContent();

  // White, to paint: no parts to colour, and its own price.
  await page.locator('label').filter({ hasText: 'White, to paint' }).click();
  await expect(part('Hair')).toHaveCount(0);
  await expect(price).not.toHaveText(inColour ?? '');
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByText('In your cart.')).toBeVisible();
  await page.goto('/cart');
  await expect(
    page.getByRole('article').filter({ hasText: `Figure Short ${tag}` }),
  ).toContainText('White, to paint');
  expect(errors).toEqual([]);
});
