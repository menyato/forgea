import { bambuThreeMf } from '../../api/test/three-mf-file';
import { signInAsAdmin } from './admin-session';
import { expect, newVisitor, test } from './fixtures';
import { lastEmailTo } from './mail';
import { signUp } from './sign-up';

test('a customer sends a sliced Bambu Studio file, gets its exact price as a quote at once, and orders; the studio downloads the file', async ({
  page,
  browser,
  baseURL,
}) => {
  const title = `Two-colour piece ${Date.now().toString(36)}`;

  // The file shows in 3D and its exact price comes from the slicer's numbers.
  await signUp(page, '/custom');
  await page.getByLabel('3D file or photo (optional)').setInputFiles({
    name: 'piece.gcode.3mf',
    mimeType: 'model/3mf',
    buffer: bambuThreeMf({ sliced: true }),
  });
  await expect(
    page.getByRole('img', { name: /3D view of your model/ }).locator('canvas'),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText(/your quote is .*: you can order straight away/),
  ).toBeVisible();
  await page.getByLabel('What is it?').fill(title);
  await page
    .getByLabel('Describe it')
    .fill('Printed as my sliced file says, in its two colours.');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Request sent.')).toBeVisible();

  // Quoted already: the customer orders without waiting for the studio.
  await expect(
    page.getByText(/Priced from your sliced file/).first(),
  ).toBeVisible();
  await page.getByLabel('Phone').fill('70 123 456');
  await page.getByLabel('Pick up from Forgea Lab (no delivery fee)').check();
  await page.getByLabel('Money transfer to our number').check();
  await page
    .getByRole('button', { name: 'Accept and place the order' })
    .click();
  await expect(page.getByText('Order placed')).toBeVisible();
  const orderNumber =
    (await page.locator('strong.font-mono').first().textContent()) ?? '';
  expect(orderNumber).toMatch(/^FG-/);

  // The studio finds the order with the customer's file ready for the slicer.
  const studio = await newVisitor(browser);
  await signInAsAdmin(studio, baseURL!);
  const admin = await studio.newPage();
  await admin.goto(`/admin/orders?q=${orderNumber}`);
  await admin.getByRole('link', { name: orderNumber }).click();
  // The order in figures, each joined to where it comes from.
  const figures = admin.getByRole('list', { name: 'This order in figures' });
  await expect(figures.getByRole('link', { name: /Filament/ })).toContainText(
    '12.5 g',
  );
  await expect(figures.getByText('Print time')).toBeVisible();
  await expect(figures.getByRole('link', { name: /Profit/ })).toBeVisible();
  await expect(
    admin.getByRole('table', { name: 'Filament by line' }),
  ).toContainText('g ');
  const download = admin.waitForEvent('download');
  await admin
    .getByRole('link', { name: 'Download print project (3MF)' })
    .click();
  expect((await download).suggestedFilename()).toBe(`${orderNumber}-print.3mf`);

  // Into production only once each colour of the file has its reel from the shelf.
  await admin
    .getByRole('button', { name: 'Deposit received, confirm' })
    .click();
  await admin.getByRole('button', { name: 'Start production' }).click();
  await expect(admin.getByText(/Pick the reel for .+ first/)).toBeVisible();
  const filaments = admin.getByRole('region', { name: 'Filaments' });
  const reels = filaments.getByRole('combobox');
  for (let i = 0; i < (await reels.count()); i++) {
    if (!(await reels.nth(i).inputValue()))
      await reels.nth(i).selectOption({ index: 1 });
  }
  await filaments.getByRole('button', { name: 'Save the reels' }).click();
  await expect(
    filaments.getByText(/Each colour of the print file has its reel/),
  ).toBeVisible();
  await admin.getByRole('button', { name: 'Start production' }).click();
  await expect(
    admin.getByRole('button', { name: 'Mark as ready' }),
  ).toBeVisible();
  await studio.close();
});

test('a customer who sends one colour themselves is priced without it, waits for the studio, and is told how much to send', async ({
  page,
  browser,
  baseURL,
}) => {
  const title = `My own red ${Date.now().toString(36)}`;
  await signUp(page, '/custom');
  await page.getByLabel('3D file or photo (optional)').setInputFiles({
    name: 'mine.gcode.3mf',
    mimeType: 'model/3mf',
    buffer: bambuThreeMf({ sliced: true }),
  });
  await expect(
    page.getByText(/your quote is .*: you can order straight away/),
  ).toBeVisible();
  // Their own filament for one colour: the price is asked again without it (the API's tests
  // check it drops), and the studio checks before quoting.
  const own = page.getByRole('group', {
    name: 'Sending us your own filament?',
  });
  const asked = page.waitForRequest(
    (r) =>
      r.method() === 'POST' &&
      /intent=estimate/.test(r.postData() ?? '') &&
      /clientColours=%5B%22.+%22%5D/.test(r.postData() ?? ''),
  );
  await own.getByRole('checkbox').first().check();
  await asked;
  await expect(
    page.getByText('We confirm the exact price with a quote.'),
  ).toBeVisible();
  await page.getByLabel('What is it?').fill(title);
  await page.getByLabel('Describe it').fill('I bring the red reel myself.');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Request sent.')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Filament to send us' }),
  ).toContainText(/uses \d+(\.\d)? g, please send at least \d+ g/);
  const number = /CR-[0-9A-Z]+/.exec(page.url())![0];

  // The studio sees what they send, already ticked on the price.
  const studio = await newVisitor(browser);
  await signInAsAdmin(studio, baseURL!);
  const admin = await studio.newPage();
  await admin.goto(`/admin/requests?filter=&q=${number}`);
  await admin.getByRole('link', { name: title }).first().click();
  await expect(admin).toHaveURL(/\/admin\/requests\/[0-9a-f-]{36}/);
  await expect(
    admin.getByText(/The customer sends their own filament: .+ at least \d+ g/),
  ).toBeVisible();
  await expect(admin.getByText('(the customer sends it)')).toBeVisible();
  await expect(admin.locator('#client-colour-0')).toBeChecked();
  await expect(admin.locator('#client-colour-1')).not.toBeChecked();
  await studio.close();
});

test('the studio prices a quotation line from a 3MF: grams, time, colours and size from the file', async ({
  page,
  context,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  const tag = Date.now().toString(36);
  await page.goto('/admin/quotations/new');
  await page.getByLabel('Customer email').fill(`quote-${tag}@example.com`);
  await page.getByLabel('Name for the order').fill('Nour Three-MF');
  await page.getByLabel('Phone').fill('70 123 456');

  await page.getByLabel(/3D file for this line/).setInputFiles({
    name: 'piece.gcode.3mf',
    mimeType: 'model/3mf',
    buffer: bambuThreeMf({ sliced: true }),
  });
  await expect(page.getByText('From a 3D file:')).toBeVisible();
  await expect(page.getByText(/12\.50 g, 1 h 30 min a piece/)).toBeVisible();
  await expect(page.getByText('(from the slicer)')).toBeVisible();
  await expect(page.getByLabel('Description')).toHaveValue('Custom print');
  await expect(page.getByLabel('Unit price')).not.toHaveValue('');
  await expect(page.getByLabel('Height')).toHaveValue('2.0');
  await expect(page.getByLabel('Made to order')).toBeChecked();

  await page.getByRole('button', { name: 'Create the quotation' }).click();
  await expect(page).toHaveURL(/\/admin\/quotations\/[0-9a-f-]{36}$/);
  // Kept with the line, read again from the file when it was saved.
  await expect(page.getByText(/12\.50 g, 1 h 30 min a piece/)).toBeVisible();
});

test('the client sends one colour themselves: it is not charged, and their quotation says how much to send', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  await signInAsAdmin(context, baseURL!);
  const email = `theirs-${Date.now().toString(36)}@example.com`;
  await page.goto('/admin/quotations/new');
  await page.getByLabel('Customer email').fill(email);
  await page.getByLabel('Name for the order').fill('Jinan Their-Filament');
  await page.getByLabel('Phone').fill('70 123 456');
  await page.getByLabel(/3D file for this line/).setInputFiles({
    name: 'theirs.gcode.3mf',
    mimeType: 'model/3mf',
    buffer: bambuThreeMf({ sliced: true }),
  });
  const price = page.getByLabel('Unit price');
  await expect(price).not.toHaveValue('');
  const shops = Number(await price.inputValue());

  // They send the first colour (10.25 g a piece): the file is read again without its cost.
  const theirs = page.locator('#line-0-client-0');
  await theirs.check();
  await expect(page.getByText(/Ticked colours are the client/)).toBeVisible();
  await expect
    .poll(async () => Number(await price.inputValue()))
    .toBeLessThan(shops);
  await expect(theirs).toBeChecked();

  await page.getByRole('button', { name: 'Create the quotation' }).click();
  await expect(page).toHaveURL(/\/admin\/quotations\/[0-9a-f-]{36}$/);
  // Kept with the line.
  await expect(page.locator('#line-0-client-0')).toBeChecked();
  await expect(page.locator('#line-0-client-1')).not.toBeChecked();

  await page.getByRole('button', { name: 'Send to the customer' }).click();
  await expect(page.getByRole('button', { name: 'Send it again' })).toBeVisible(
    { timeout: 15_000 },
  );
  // 10.25 g, and 25 % more but at least 10 g, in whole 5 g: 25 g.
  const mail = await lastEmailTo(email);
  expect(mail).toContain('Filament to send us');
  expect(mail).toMatch(/uses 10\.\d g, please send at least 25 g/);

  // The link in the email shows them the same, no account needed.
  const link = /\/q\/[\w.-]+/.exec(mail)?.[0];
  expect(link).toBeTruthy();
  const visitor = await newVisitor(browser);
  const client = await visitor.newPage();
  await client.goto(link!);
  const toSend = client.getByRole('region', { name: 'Filament to send us' });
  await expect(toSend).toContainText(/please send at least 25 g/);
  await visitor.close();

  // They said yes: the order knows that colour is theirs, so only the other one needs a reel.
  await page.getByRole('button', { name: 'Confirm: create the order' }).click();
  const created = page.getByText(/Sales order FG-\d{4}-\d{4,} created/);
  await expect(created).toBeVisible();
  const order =
    (await created.textContent())?.match(/FG-\d{4}-\d{4,}/)?.[0] ?? '';
  await page.goto(`/admin/orders?q=${order}`);
  await page.getByRole('link', { name: order }).first().click();
  const filaments = page.getByRole('region', { name: 'Filaments' });
  await expect(
    filaments.getByText(/The client sends this filament: it costs us nothing/),
  ).toHaveCount(1);
  await expect(
    filaments.getByLabel('The client sends this filament').first(),
  ).toBeChecked();
  await page
    .getByRole('button', {
      name: /^(Deposit received, confirm|Confirm the order)$/,
    })
    .click();
  const reels = filaments.getByRole('combobox');
  await expect(reels).toHaveCount(1);
  if (!(await reels.inputValue())) await reels.selectOption({ index: 1 });
  await filaments.getByRole('button', { name: 'Save the reels' }).click();
  await expect(
    filaments.getByText(
      /Each colour of the print file has its reel, or the client sends it/,
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Start production' }).click();
  await expect(
    page.getByRole('button', { name: 'Mark as ready' }),
  ).toBeVisible();
});
