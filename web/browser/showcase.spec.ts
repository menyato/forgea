import type { Page } from '@playwright/test';
import { cube } from '../../api/prisma/example-models';
import { signInAsAdmin, signInAsTeamMember } from './admin-session';
import { expect, newVisitor, test } from './fixtures';
import { signUp } from './sign-up';

/** Written where a phone writes the place a photo was taken. */
const SECRET = 'GPS-33.8938N-35.5018E';

/** A real JPEG, with camera details (an EXIF segment) as a phone's photo carries them. */
async function phonePhoto(page: Page, colour: string): Promise<Buffer> {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 400, 300);
    return canvas.toDataURL('image/jpeg').split(',')[1]!;
  }, colour);
  const jpeg = Buffer.from(base64, 'base64');
  const body = Buffer.from(`Exif\0\0${SECRET}`, 'latin1');
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}

const faults = (page: Page, into: string[]) => {
  page.on('console', (m) => {
    if (m.type() === 'error') into.push(m.text());
  });
  page.on('pageerror', (e) => into.push(e.message));
};

test('the owner shows custom work: the client’s picture beside the model, the name hidden until allowed', async ({
  page,
  context,
  browser,
  baseURL,
  isMobile,
}) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  faults(page, problems);
  await signInAsAdmin(context, baseURL!);
  const tag = `${Date.now().toString(36)}${isMobile ? 'p' : 'd'}`;
  const title = `Smart cane ${tag}`;

  await page.goto('/admin/showcase');
  await page.getByRole('link', { name: 'New showcase page' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await expect(page.getByLabel('Web address')).toHaveValue(`smart-cane-${tag}`);
  await page
    .getByLabel('Story')
    .fill('A client sent a drawing.\n\nWe modelled and printed it.');
  await page.getByLabel(/^Client/).fill(`Rana ${tag}`);

  // The picture is drawn again before it is sent: what the camera wrote stays behind.
  const gave = page.getByRole('region', { name: 'What the client gave' });
  await gave.getByLabel(/Add their picture/).setInputFiles({
    name: 'rana-home.jpg',
    mimeType: 'image/jpeg',
    buffer: await phonePhoto(page, '#3366aa'),
  });
  await gave.getByRole('button', { name: 'Upload' }).click();
  const added = gave.getByRole('img', { name: 'Photo 1' });
  await expect(added).toBeVisible();
  const src = (await added.getAttribute('src'))!;
  const kept = await (await page.request.get(src)).body();
  expect(kept.length).toBeGreaterThan(100);
  expect(kept.includes(Buffer.from(SECRET))).toBe(false);
  // What isn't a picture is never sent.
  await gave.getByLabel(/Add their picture/).setInputFiles({
    name: 'notes.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not a picture'),
  });
  await gave.getByRole('button', { name: 'Upload' }).click();
  await expect(gave.getByRole('alert')).toContainText('can’t be read');

  const prints = page.getByRole('region', { name: 'Photos of the print' });
  await prints.getByLabel(/Add a photo/).setInputFiles({
    name: 'print.jpg',
    mimeType: 'image/jpeg',
    buffer: await phonePhoto(page, '#aa6633'),
  });
  await prints.getByRole('button', { name: 'Upload' }).click();
  await expect(prints.getByRole('img', { name: 'Photo 1' })).toBeVisible();

  const made = page.getByRole('region', { name: 'Our 3D model' });
  await made.getByLabel(/3D model \(STL, GLB or 3MF/).setInputFiles({
    name: 'cane.stl',
    mimeType: 'model/stl',
    buffer: cube(30),
  });
  await made.getByRole('button', { name: 'Upload' }).click();
  await expect(made.locator('canvas')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Add to the showcase' }).click();
  await expect(page).toHaveURL(/\/admin\/showcase\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Not published: only the team')).toBeVisible();

  // Nobody sees it yet.
  const visitorContext = await newVisitor(browser);
  const visitor = await visitorContext.newPage();
  expect((await visitor.goto(`/showcase/smart-cane-${tag}`))!.status()).toBe(
    404,
  );
  expect((await visitor.request.get(src)).status()).toBe(404);

  await page.getByLabel('Published').check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // From the custom order page to the showcase, to the page itself.
  faults(visitor, problems);
  await visitor.goto('/custom');
  await visitor
    .getByRole('link', { name: 'See what clients gave us and what we made' })
    .click();
  await expect(visitor).toHaveURL(/\/showcase$/);
  await visitor.getByRole('link', { name: title }).click();
  await expect(
    visitor.getByRole('heading', { level: 1, name: title }),
  ).toBeVisible();
  await expect(
    visitor.getByRole('img', { name: `What the client gave for ${title}` }),
  ).toBeVisible();
  await expect(
    visitor.getByRole('img', { name: new RegExp(`3D view of ${title}`) }),
  ).toBeVisible();
  await expect(visitor.locator('main canvas')).toBeVisible({
    timeout: 20_000,
  });
  await expect(visitor.getByText('We modelled and printed it.')).toBeVisible();
  await expect(
    visitor.getByRole('img', { name: `${title}, printed`, exact: true }),
  ).toBeVisible();
  // Neither the page nor the data sent with it says who the client is.
  expect(await visitor.content()).not.toContain(`Rana ${tag}`);
  expect(await (await visitor.request.get('/showcase')).text()).not.toContain(
    `Rana ${tag}`,
  );
  expect(await (await visitor.request.get('/sitemap.xml')).text()).toContain(
    `/showcase/smart-cane-${tag}`,
  );

  // Named once they agreed.
  await page.getByLabel('The client agreed to be named').check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(async () => {
    await visitor.reload();
    await expect(visitor.getByText(`Made for Rana ${tag}`)).toBeVisible({
      timeout: 3_000,
    });
  }).toPass({ timeout: 30_000 });

  // Deleted: gone for everyone.
  await page.getByRole('button', { name: 'Delete this page…' }).click();
  await page.getByRole('button', { name: 'Delete it' }).click();
  await expect(page).toHaveURL(/\/admin\/showcase$/);
  expect(
    (await visitor.request.get(`/showcase/smart-cane-${tag}`)).status(),
  ).toBe(404);
  expect(problems.filter((p) => !p.includes('404'))).toEqual([]);
  await visitorContext.close();
});

test('a studio-only product gives its model to a page and stays out of the shop', async ({
  page,
  context,
  browser,
  baseURL,
  isMobile,
}) => {
  test.skip(isMobile, 'the same pages on both sizes');
  test.setTimeout(120_000);
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36);
  const name = `Private cane ${tag}`;

  await page.goto('/admin/products/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Description').fill('Only for the studio.');
  await page.getByLabel(/3D model \(STL, GLB or 3MF/).setInputFiles({
    name: 'cube.stl',
    mimeType: 'model/stl',
    buffer: cube(30),
  });
  await page
    .getByRole('button', { name: 'Upload', exact: true })
    .first()
    .click();
  await page.getByRole('button', { name: 'Use these numbers' }).click();
  await page.getByLabel('Studio only (never sold)').check();
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}/);

  await page.goto('/admin/showcase/new');
  await page.getByLabel('Title', { exact: true }).fill(name);
  await page.getByLabel('Story').fill('Made from a drawing.');
  const gave = page.getByRole('region', { name: 'What the client gave' });
  await gave.getByLabel(/Add their picture/).setInputFiles({
    name: 'drawing.jpg',
    mimeType: 'image/jpeg',
    buffer: await phonePhoto(page, '#2a7a4a'),
  });
  await gave.getByRole('button', { name: 'Upload' }).click();
  await expect(gave.getByRole('img', { name: 'Photo 1' })).toBeVisible();
  await page
    .getByLabel('Show the model of')
    .selectOption({ label: `${name} (studio only)` });
  await page.getByLabel('Published').check();
  await page.getByRole('button', { name: 'Add to the showcase' }).click();
  await expect(page).toHaveURL(/\/admin\/showcase\/[0-9a-f-]{36}$/);

  const visitor = await (await newVisitor(browser)).newPage();
  await visitor.goto(`/showcase/private-cane-${tag}`);
  await expect(visitor.locator('main canvas')).toBeVisible({
    timeout: 20_000,
  });
  await expect(visitor.getByRole('link', { name: /in the shop/ })).toHaveCount(
    0,
  );
  expect(
    (await visitor.request.get(`/products/private-cane-${tag}`)).status(),
  ).toBe(404);
  await visitor.goto(`/shop?q=${encodeURIComponent(name)}`);
  await expect(visitor.getByText(/Nothing matches/)).toBeVisible();

  // A team member without the permission may not open the showcase's pages.
  const other = await newVisitor(browser);
  await signInAsTeamMember(other, baseURL!, 'DESIGNER');
  const designer = await other.newPage();
  expect((await designer.goto('/admin/showcase'))!.status()).toBe(403);
  await page.getByRole('button', { name: 'Delete this page…' }).click();
  await page.getByRole('button', { name: 'Delete it' }).click();
  await expect(page).toHaveURL(/\/admin\/showcase$/);
});

test('an order becomes a showcase page: the picture its customer sent, our model, a photo of the print', async ({
  page,
  browser,
  baseURL,
  isMobile,
}) => {
  test.setTimeout(150_000);
  const problems: string[] = [];
  const title = `Truck keychain ${Date.now().toString(36)}${isMobile ? 'p' : 'd'}`;

  // The customer sends a picture; the studio quotes it; they accept: an order.
  await signUp(page, '/custom');
  await page.getByLabel('3D file or photo (optional)').setInputFiles({
    name: 'IMG_2041.jpg',
    mimeType: 'image/jpeg',
    buffer: await phonePhoto(page, '#884422'),
  });
  await expect(page.getByRole('img', { name: 'Your photo' })).toBeVisible();
  await page.getByLabel('What is it?').fill(title);
  await page.getByLabel('Describe it').fill('A keychain like this picture.');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Request sent.')).toBeVisible();
  const requestUrl = page.url();

  const studio = await newVisitor(browser);
  await signInAsAdmin(studio, baseURL!);
  const admin = await studio.newPage();
  faults(admin, problems);
  await admin.goto('/admin/requests?status=SUBMITTED');
  await admin.getByRole('link', { name: new RegExp(title) }).click();
  await admin.getByLabel('Price (USD, for everything)').fill('12');
  await admin.getByRole('button', { name: 'Send the quote' }).click();
  await expect(
    admin.locator('p[aria-live="polite"]').getByText('Saved', { exact: true }),
  ).toBeVisible();
  await page.goto(requestUrl);
  await page.getByLabel('Phone').fill('70 123 456');
  await page.getByLabel('Pick up from Forgea Lab (no delivery fee)').check();
  await page.getByLabel('Money transfer to our number').check();
  await page
    .getByRole('button', { name: 'Accept and place the order' })
    .click();
  await expect(page.getByText('Order placed')).toBeVisible();
  const orderNumber =
    (await page.locator('strong.font-mono').first().textContent()) ?? '';

  // The order's page starts the showcase page, filled in.
  await admin.goto(`/admin/orders?q=${orderNumber}`);
  await admin.getByRole('link', { name: orderNumber }).click();
  await admin.getByRole('button', { name: 'Show this work' }).click();
  await expect(admin).toHaveURL(/\/admin\/showcase\/[0-9a-f-]{36}$/);
  await expect(admin.getByLabel('Title', { exact: true })).toHaveValue(title);
  await expect(admin.getByLabel(/^Client/)).toHaveValue('Rana Request');
  const gave = admin.getByRole('region', { name: 'What the client gave' });
  const added = gave.getByRole('img', { name: 'Photo 1' });
  await expect(added).toBeVisible({ timeout: 20_000 });
  const kept = await (
    await admin.request.get((await added.getAttribute('src'))!)
  ).body();
  expect(kept.includes(Buffer.from(SECRET))).toBe(false);
  // The real photo, the model, the story; then it is published.
  const prints = admin.getByRole('region', { name: 'Photos of the print' });
  await prints.getByLabel(/Add a photo/).setInputFiles({
    name: 'print.jpg',
    mimeType: 'image/jpeg',
    buffer: await phonePhoto(admin, '#225588'),
  });
  await prints.getByRole('button', { name: 'Upload' }).click();
  await expect(prints.getByRole('img', { name: 'Photo 1' })).toBeVisible();
  const made = admin.getByRole('region', { name: 'Our 3D model' });
  await made.getByLabel(/3D model \(STL, GLB or 3MF/).setInputFiles({
    name: 'truck.stl',
    mimeType: 'model/stl',
    buffer: cube(30),
  });
  await made.getByRole('button', { name: 'Upload' }).click();
  await expect(made.locator('canvas')).toBeVisible({ timeout: 20_000 });
  await admin
    .getByRole('textbox', { name: 'Story' })
    .fill('They sent a picture of their truck.');
  await admin.getByLabel('Published').check();
  await admin.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(admin.getByText('Saved', { exact: true })).toBeVisible();

  const visitor = await (await newVisitor(browser)).newPage();
  faults(visitor, problems);
  await visitor.goto('/showcase');
  await visitor.getByRole('link', { name: title }).click();
  for (const step of [
    'What we were given',
    'What we modelled',
    'What came off the printer',
  ])
    await expect(visitor.getByText(step)).toBeVisible();
  expect(await visitor.content()).not.toContain('Rana Request');
  expect(await visitor.content()).not.toContain(orderNumber);

  // The order opens its page; deleted, it offers to start one again.
  await admin.goto(`/admin/orders?q=${orderNumber}`);
  await admin.getByRole('link', { name: orderNumber }).click();
  await admin.getByRole('link', { name: 'Open its showcase page' }).click();
  await admin.getByRole('button', { name: 'Delete this page…' }).click();
  await admin.getByRole('button', { name: 'Delete it' }).click();
  await expect(admin).toHaveURL(/\/admin\/showcase$/);
  expect(problems).toEqual([]);
  await studio.close();
});
