import { cube } from '../../api/prisma/example-models';
import { signInAsAdmin } from './admin-session';
import { expect, formPage, test } from './fixtures';

/** A badge: a square with a square hole. */
const BADGE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0 H100 V100 H0 Z M30 30 V70 H70 V30 Z"/></svg>';

test('the owner puts a name and a logo on any product; a customer writes their own name', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36);

  // A logo, from an SVG drawing.
  await page.goto('/admin/logos/new');
  await page.getByLabel('SVG file (up to 1 MB)').setInputFiles({
    name: 'badge.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(BADGE),
  });
  await page.getByLabel('Name', { exact: true }).fill(`Badge ${tag}`);
  await page.getByRole('button', { name: 'Add the logo' }).click();
  await expect(page).toHaveURL(/\/admin\/logos\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole('img', { name: `The Badge ${tag} logo` }),
  ).toBeVisible();

  // A product with a model, a name on its front and the logo on top.
  const name = `Name cube ${tag}`;
  await page.goto('/admin/products/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Description').fill('A cube that carries a name.');
  await page.getByLabel(/3D model \(STL, GLB or 3MF/).setInputFiles({
    name: 'cube.stl',
    mimeType: 'model/stl',
    buffer: cube(40),
  });
  await page
    .getByRole('button', { name: 'Upload', exact: true })
    .first()
    .click();
  await page.getByRole('button', { name: 'Use these numbers' }).click();
  await expect(page.getByLabel('Material (g)')).not.toHaveValue('');

  // The section starts folded on a new product.
  await formPage(page, 'Text & logos');
  await page.getByText('Text and logos', { exact: true }).click();
  await page
    .getByLabel('Colours they print in')
    .selectOption({ label: 'Colour' });
  await page.getByRole('button', { name: 'Add text' }).click();
  await page
    .getByLabel('Text it shows (customers may change it)')
    .fill('Forgea');
  // Its own 3D view is measured, then the sides can be picked.
  const front = page.getByRole('button', { name: 'Front', exact: true });
  await expect(front).toBeEnabled({ timeout: 20_000 });
  await front.click();
  await page.getByRole('button', { name: 'Add a logo' }).click();
  await page.getByLabel('Logo', { exact: true }).selectOption({
    label: `Badge ${tag}`,
  });
  await page.getByRole('button', { name: 'Top', exact: true }).last().click();
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);
  await formPage(page, 'Text & logos');
  await expect(page.getByText(/2 places/)).toBeVisible();

  // In the shop: the customer types their name, and the cart keeps it.
  await page.goto(`/products/name-cube-${tag}`);
  await expect(
    page.getByRole('heading', { name: 'Make it yours' }),
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Sara');
  await page.getByLabel('Show the logo').uncheck();

  // They draw on it too, over the whole page: a line and a sticker, one of them undone.
  await page.getByRole('button', { name: 'Design it full screen' }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  const model = page.locator('canvas');
  await expect(model).toBeVisible({ timeout: 20_000 });
  const undo = page.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeDisabled();
  const on = (await model.boundingBox())!;
  const [x, y] = [on.x + on.width / 2, on.y + on.height * 0.6];
  await expect(async () => {
    await page.mouse.move(x - 20, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y, { steps: 6 });
    await page.mouse.up();
    await expect(undo).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByText('Stickers', { exact: true }).click();
  await page.mouse.click(x, y + 10);
  await undo.click();
  await expect(undo).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'Draw' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByText('In your cart.')).toBeVisible();
  await page.goto('/cart');
  const line = page.getByRole('article').filter({ hasText: name }).first();
  await expect(line.getByText('“Sara”')).toBeVisible();
  await expect(line.getByText(/Your drawing/)).toBeVisible();
  // Turned off: no logo on it.
  await expect(line.getByText(`Badge ${tag}`)).toHaveCount(0);
});

test('a customer drags and sizes a logo on the model: it never leaves its face, and the cart keeps it', async ({
  page,
  context,
  baseURL,
  isMobile,
}) => {
  test.setTimeout(120_000);
  const faults: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') faults.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => faults.push(`crash: ${e.message}`));
  await signInAsAdmin(context, baseURL!);
  const tag = `${Date.now().toString(36)}m`;
  await page.goto('/admin/logos/new');
  await page.getByLabel('SVG file (up to 1 MB)').setInputFiles({
    name: 'badge.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(BADGE),
  });
  await page.getByLabel('Name', { exact: true }).fill(`Badge ${tag}`);
  await page.getByRole('button', { name: 'Add the logo' }).click();
  await expect(page).toHaveURL(/\/admin\/logos\/[0-9a-f-]{36}$/);

  // The owner places a logo on a face of the model by pressing on it.
  await page.goto('/admin/products/new');
  await page.getByLabel('Name', { exact: true }).fill(`Logo cube ${tag}`);
  await page.getByLabel('Description').fill('A cube that carries a logo.');
  await page.getByLabel(/3D model \(STL, GLB or 3MF/).setInputFiles({
    name: 'cube.stl',
    mimeType: 'model/stl',
    buffer: cube(40),
  });
  await page
    .getByRole('button', { name: 'Upload', exact: true })
    .first()
    .click();
  await page.getByRole('button', { name: 'Use these numbers' }).click();
  await formPage(page, 'Text & logos');
  await page.getByText('Text and logos', { exact: true }).click();
  await page
    .getByLabel('Colours they print in')
    .selectOption({ label: 'Colour' });
  await page.getByRole('button', { name: 'Add a logo' }).click();
  await page.getByLabel('Logo', { exact: true }).selectOption({
    label: `Badge ${tag}`,
  });
  const front = page.getByRole('button', { name: 'Front', exact: true });
  await expect(front).toBeEnabled({ timeout: 20_000 });
  const model = page.getByRole('img', { name: /with its text and logos/ });
  await page.getByRole('button', { name: 'Place it on the model' }).click();
  await model.scrollIntoViewIfNeeded();
  const onFace = page.getByText(/Kept inside the face it sits on/);
  await expect(async () => {
    const box = (await model.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.55);
    await expect(onFace).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);

  // The customer drags it, far past the edge: it stops inside.
  await page.goto(`/products/logo-cube-${tag}`);
  const place = page.locator('[data-place-logo]');
  const canvas = place.getByRole('application');
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  const logo = canvas.locator('[data-logo]');
  const faceBox = async () =>
    (await canvas.locator('path').first().boundingBox())!;
  const inside = async () => {
    const l = (await logo.locator('path').first().boundingBox())!;
    const f = await faceBox();
    expect(l.x).toBeGreaterThanOrEqual(f.x - 1.5);
    expect(l.y).toBeGreaterThanOrEqual(f.y - 1.5);
    expect(l.x + l.width).toBeLessThanOrEqual(f.x + f.width + 1.5);
    expect(l.y + l.height).toBeLessThanOrEqual(f.y + f.height + 1.5);
  };
  const back = place.getByRole('button', { name: 'Back to where it was' });
  await expect(back).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  const before = (await logo.boundingBox())!;
  if (isMobile) {
    await canvas.focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowRight');
  } else {
    const [cx, cy] = [
      before.x + before.width / 2,
      before.y + before.height / 2,
    ];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 900, cy - 900, { steps: 8 });
    await inside();
    await page.mouse.up();
  }
  await expect(back).toBeEnabled();
  await expect
    .poll(async () => (await logo.boundingBox())!.x)
    .toBeGreaterThan(before.x + 4);
  await inside();

  // Sized: smaller with the slider, then by a corner, as big as the face at most.
  const size = place.getByRole('slider', { name: /size/ });
  await size.fill('6');
  await expect(place.getByText('6 mm')).toBeVisible();
  await inside();
  if (!isMobile) {
    const corner = (await canvas.locator('[data-handle="sw"]').boundingBox())!;
    const [hx, hy] = [
      corner.x + corner.width / 2,
      corner.y + corner.height / 2,
    ];
    await page.mouse.move(hx, hy);
    await page.mouse.down();
    await page.mouse.move(hx - 400, hy + 400, { steps: 8 });
    await page.mouse.up();
    await expect(place.getByText('6 mm')).toHaveCount(0);
    await expect
      .poll(
        async () => (await logo.locator('path').first().boundingBox())!.width,
      )
      .toBeGreaterThan((await faceBox()).width * 0.8);
    await inside();
  }
  // Stretched: wider, as tall, still inside.
  await size.fill('6');
  await page.waitForTimeout(700);
  const plain = (await logo.locator('path').first().boundingBox())!;
  await place.getByRole('slider', { name: /stretch/ }).fill('2');
  await expect(place.getByText('200%')).toBeVisible();
  await expect
    .poll(async () => (await logo.locator('path').first().boundingBox())!.width)
    .toBeGreaterThan(plain.width * 1.7);
  await page.waitForTimeout(700);
  await inside();
  await back.click();
  await expect(back).toBeDisabled();

  // On the model itself too: pressing on the logo and dragging moves it, kept on its face.
  if (!isMobile) {
    const viewer = page.getByRole('img', { name: /3D view of Logo cube/ });
    await viewer.scrollIntoViewIfNeeded();
    await expect(viewer.locator('canvas')).toBeVisible();
    await expect(async () => {
      const box = (await viewer.boundingBox())!;
      // It stands still, the logo towards the viewer: the first spot that grabs it.
      for (const fx of [0.4, 0.45, 0.5, 0.35, 0.55, 0.3, 0.6])
        for (const fy of [0.5, 0.45, 0.55, 0.6, 0.4]) {
          const [x, y] = [box.x + box.width * fx, box.y + box.height * fy];
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + 30, y - 10, { steps: 4 });
          await page.mouse.up();
          if (await back.isEnabled()) return;
          // A miss turned the model instead: turned back, or a few would face the logo away.
          await page.mouse.move(x + 30, y - 10);
          await page.mouse.down();
          await page.mouse.move(x, y, { steps: 4 });
          await page.mouse.up();
          if (await back.isEnabled()) return;
        }
      expect(await back.isEnabled()).toBe(true);
    }).toPass({ timeout: 30_000 });
    await inside();
    await back.click();
  }
  await canvas.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(back).toBeEnabled();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByText('In your cart.')).toBeVisible({
    timeout: 15_000,
  });
  expect(faults).toEqual([]);
});
