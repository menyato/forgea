import { crc32, deflateSync } from 'node:zlib';
import { signInAsAdmin } from './admin-session';
import { expect, formPage, newVisitor, test } from './fixtures';

/** A PNG picture (RGBA) painted by `paint`, as a customer's photo or logo file would be. */
function png(
  w: number,
  h: number,
  paint: (x: number, y: number) => [number, number, number],
): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      raw.set([...paint(x, y), 255], y * (w * 4 + 1) + 1 + x * 4);
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), body])) >>> 0);
    return Buffer.concat([len, Buffer.from(type), body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * A photo: shades of grey with a lighter disc in the middle, and fine grain as a real one has
 * (the quick and the full pass over it measure a little differently).
 */
const PHOTO = png(160, 200, (x, y) => {
  const v = Math.round(
    60 + 150 * Math.max(0, 1 - Math.hypot(x - 80, y - 100) / 110),
  );
  const grain = ((x * 7 + y * 13) % 11) * 4 - 20;
  return [v + grain, v + grain, v + grain];
});
/** A logo: a dark blue ring on white. */
const LOGO = png(120, 120, (x, y) => {
  const d = Math.hypot(x - 60, y - 60);
  return d < 45 && d > 25 ? [31, 95, 191] : [250, 250, 250];
});
/** A photo in colour: a blue sky over warm sand, shaded. */
const SEASIDE = png(160, 200, (x, y) => {
  const shade = ((x * 7 + y * 13) % 17) * 2 + Math.round(x / 4);
  return y < 100
    ? [30 + shade, 90 + shade, 180 + shade]
    : [190 + shade / 2, 130 + shade / 2, 50 + shade / 2];
});

test('a light box: the owner sets it up, a visitor switches its light and makes their own panel', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  // The owner makes the logo plaque light up, with customers' own panels (Dashboard → Light).
  const studio = await newVisitor(browser);
  await signInAsAdmin(studio, baseURL!);
  const admin = await studio.newPage();
  await admin.goto('/admin/products?q=Forgea%20logo%20plaque');
  await admin.getByRole('link', { name: 'Forgea logo plaque' }).first().click();
  await formPage(admin, 'Light');
  const starts = admin.getByRole('button', { name: 'It lights up' });
  if (await starts.isVisible()) {
    await starts.click();
    await admin
      .getByLabel('Customers may make the panel from their own picture or logo')
      .check();
    const reelOf = async (role: string, colour: string) => {
      const select = admin.getByLabel(new RegExp(`^${role} printed from`));
      const label = (await select.locator('option').allTextContents()).find(
        (t) => t.includes(`· ${colour} (`),
      );
      await select.selectOption({ label: label! });
    };
    await reelOf('White', 'White');
    await reelOf('Magenta', 'Sand');
    await reelOf('Gold silk', 'Copper silk');
    await reelOf('Black', 'Black');
    await admin.getByRole('button', { name: 'Save product' }).click();
    await expect(admin.getByText('Saved', { exact: true })).toBeVisible({
      timeout: 20_000,
    });
  }
  await studio.close();

  await page.goto('/products/forgea-logo');
  let asked = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/products/forgea-logo')) asked++;
  });
  // Counted, as "In your cart." may still be there from the piece added before.
  const inCart = (count: number) =>
    expect(
      page.getByRole('link', { name: new RegExp(`^Cart, ${count} item`) }),
    ).toBeVisible({ timeout: 30_000 });
  // The light switches on and off on the 3D view, from the keyboard too.
  const light = page.getByRole('switch', { name: /Light/ });
  await expect(light).toHaveAttribute('aria-checked', 'false');
  await light.focus();
  await page.keyboard.press('Space');
  await expect(light).toHaveAttribute('aria-checked', 'true');

  // A photo: made into a panel in the browser, white only suggested, shown on the model.
  const maker = page.getByRole('region', { name: /Your own panel/ });
  await maker.locator('input[name="light-picture"]').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: PHOTO,
  });
  await expect(maker.getByText(/photo\.png: on your panel/)).toBeVisible({
    timeout: 20_000,
  });
  // White only is suggested for a photo in shades of grey, and chosen for them.
  const white = maker.getByRole('radio', { name: /^White only/ });
  await expect(white).toHaveAccessibleName(/Suggested for this picture/);
  await expect(white).toBeChecked();
  await expect(maker.getByText('Making your panel')).toHaveCount(0, {
    timeout: 30_000,
  });
  // Made and priced, the page rests: no price asked, no panel made, until something changes.
  await page.waitForTimeout(2_000);
  const settled = asked;
  await page.waitForTimeout(3_000);
  expect(asked).toBe(settled);
  await expect(maker.getByText('Your panel is on the 3D view.')).toBeVisible();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await inCart(1);

  // A logo: inlaid in flat colours, suggested for it.
  await maker.locator('input[name="light-picture"]').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: LOGO,
  });
  // Pressed at once: the cart waits for the panel, never taking the one shown instead.
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await inCart(2);
  const flat = maker.getByRole('radio', { name: /^Logo in flat colours/ });
  await expect(flat).toHaveAccessibleName(/Suggested for this picture/, {
    timeout: 20_000,
  });
  await expect(flat).toBeChecked();
  // It starts in the logo's own colour, not one of the studio's reels; theirs to change.
  const colour = maker.locator('input[name$="-ink-0"]');
  await expect(colour).toHaveValue('#1f5fbf');
  await expect(maker.getByText(/Copper silk|Sand/)).toHaveCount(0);
  await colour.fill('#20a040');
  await expect(maker.getByRole('button', { name: 'Blue' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await inCart(3);

  // A photo in colour: blended, mixed from its own colours, each theirs to change too.
  await maker.locator('input[name="light-picture"]').setInputFiles({
    name: 'seaside.png',
    mimeType: 'image/png',
    buffer: SEASIDE,
  });
  await maker.getByRole('radio', { name: /^Blended colours/ }).check();
  const mix = [0, 1].map((i) => maker.locator(`input[name$="-mix-${i}"]`));
  const names = await Promise.all(
    mix.map((m) => m.evaluate((el) => el.closest('label')!.innerText)),
  );
  expect(names.join(' ')).toMatch(/blue/i);
  await expect(maker.getByText('Making your panel')).toHaveCount(0, {
    timeout: 30_000,
  });
  const wider = await page.evaluate(() => {
    const el = document.documentElement;
    return el.scrollWidth - el.clientWidth;
  });
  expect(wider).toBeLessThanOrEqual(0);

  await page.goto('/cart');
  const lines = page
    .getByRole('article')
    .filter({ hasText: 'Forgea logo plaque' });
  await expect(lines.getByText(/Your own panel: White only/)).toBeVisible();
  const logos = lines.filter({ hasText: 'Logo in flat colours' });
  await expect(logos).toHaveCount(2);
  await expect(logos.getByText('Blue', { exact: true })).toBeVisible();
  await expect(logos.getByText('Green', { exact: true })).toBeVisible();
});
