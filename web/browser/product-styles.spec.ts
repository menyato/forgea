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
        choices: ['Red', 'Black'],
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
    likeness: true,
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

  // Hair comes in hair colours only; what is worn in any.
  await expect(part('Hair').getByRole('radio')).toHaveCount(2);
  await expect(part('Clothes').getByRole('radio')).toHaveCount(4);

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

  // Made like someone: the request starts in this style and these colours, and needs a photo.
  await page.getByRole('link', { name: 'Start with a photo' }).click();
  await expect(
    page.getByRole('heading', { name: 'A figure of someone you know.' }),
  ).toBeVisible();
  const words = page.getByLabel('Describe it');
  await expect(words).toHaveValue(/Hair: Black, Clothes: Copper/);
  const send = page.getByRole('button', { name: 'Send request' });
  await send.click();
  await expect(page.getByText('Add a photo of the person first')).toBeVisible();
  await page.getByLabel('Their photo').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({
      clip: { x: 0, y: 0, width: 64, height: 64 },
    }),
  });
  await expect(page.getByAltText('Your photo')).toBeVisible();
  await send.click();
  await expect(page.getByText('Tick that you may send us')).toBeVisible();
  await page.getByLabel('It is my photo').check();
  await send.click();
  await expect(page).toHaveURL(/\/requests\/CR-/);
  // The two refusals above answer 400, which Chrome notes in the console by itself.
  errors.splice(
    0,
    errors.length,
    ...errors.filter((e) => !e.includes('status of 400')),
  );
  await page.goto(`/products/figure-short-${tag}`);
  await colour('Hair', 'Black').click();
  await colour('Clothes', 'Copper').click();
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

test('a figure in swappable pieces: the hat goes on, and only then has a colour', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const hat = `Hat ${tag}`;
  const file = figures(tag);
  const figure = file.products[0]!;
  const [hair, clothes] = figure.colours!;
  file.optionGroups.push({
    ...file.optionGroups[0]!,
    name: hat,
    values: ['None', 'Beanie'].map((label, i) => ({
      ...file.optionGroups[0]!.values[0]!,
      label,
      swatchHex: null,
      sortOrder: i,
    })),
  });
  file.products = [
    {
      ...figure,
      family: null,
      model: {
        name: 'figure.3mf',
        base64: bambuThreeMf({
          sliced: false,
          pieces: {
            version: 1,
            start: { [hat]: 'None' },
            choices: { [hat]: ['None', 'Beanie'] },
            pieces: { '2': { [hat]: ['Beanie'] } },
          },
        }).toString('base64'),
      },
      options: [
        {
          group: hat,
          required: true,
          values: ['None', 'Beanie'],
          default: 'None',
        },
      ],
      colours: [
        hair!,
        {
          ...clothes!,
          part: 'Hat colour',
          shownFor: { option: hat, values: ['Beanie'] },
        },
      ],
      looks: [
        {
          group: 'Look',
          name: 'Winter',
          picks: { [hat]: 'Beanie', Hair: 'Black', 'Hat colour': 'Copper' },
        },
      ],
    },
  ];
  await page.goto('/admin/catalog');
  await page.locator('input[type=file][name=file]').setInputFiles({
    name: 'figure.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.getByRole('button', { name: /^Import/ }).click();
  await expect(page.getByText(/^Imported\. Added/)).toBeVisible({
    timeout: 30_000,
  });
  await page.goto(`/products/${figure.slug}`);
  const colour = page.getByRole('group', { name: 'Hat colour', exact: true });
  await expect(page.locator('canvas')).toBeVisible();
  await expect(colour).toHaveCount(0);
  await page.locator('label').filter({ hasText: 'Beanie' }).click();
  await expect(colour.getByRole('radio')).toHaveCount(4);
  // A ready-made look picks the shape and the colours at once; a link opens on a design.
  const winter = page.getByRole('button', { name: 'Winter' });
  await expect(winter).toHaveAttribute('aria-pressed', 'false');
  await winter.click();
  await expect(winter).toHaveAttribute('aria-pressed', 'true');
  await expect(colour.getByLabel('Copper')).toBeChecked();
  const design = JSON.stringify({ [hat]: 'Beanie', 'Hat colour': 'Black' });
  await page.goto(
    `/products/${figure.slug}?design=${encodeURIComponent(design)}`,
  );
  await expect(colour.getByLabel('Black')).toBeChecked();
  // A photo request starts from the shape too.
  await page.getByRole('link', { name: 'Start with a photo' }).click();
  await expect(page.getByLabel('Describe it')).toHaveValue(
    new RegExp(`${hat}: Beanie`),
  );
});
