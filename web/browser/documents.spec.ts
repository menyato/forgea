import type { Page } from '@playwright/test';
import { signInAsAdmin } from './admin-session';
import { expect, formPage, newVisitor, test } from './fixtures';
import { signUp } from './sign-up';

test.skip(({ isMobile }) => isMobile, 'Papers are printed from a desk');

/** Console errors, crashes and server errors: any of them fails the journey. */
function watch(page: Page) {
  const faults: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') faults.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => faults.push(`crash: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) faults.push(`${r.status()} ${r.url()}`);
  });
  return faults;
}

/** What comes out of the printer: how many pages. */
async function pages(page: Page, name: string): Promise<number> {
  const pdf = await page.pdf({
    preferCSSPageSize: true,
    printBackground: true,
    ...(process.env['PRINTS_DIR']
      ? { path: `${process.env['PRINTS_DIR']}/${name}.pdf` }
      : {}),
  });
  return (pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
}

test('an order is printed: delivery note, label, invoice and receipt, as the owner set the forms', async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const faults = watch(page);
  const tag = Date.now().toString(36);

  // A customer orders two of something, delivered, cash to the courier.
  const visitor = await newVisitor(browser);
  const shopper = await visitor.newPage();
  await signUp(shopper, '/shop');
  await shopper.goto('/products/phone-stand');
  await shopper.getByLabel('Quantity').fill('2');
  await shopper.getByRole('button', { name: 'Add to cart' }).click();
  await expect(shopper.getByText('In your cart.')).toBeVisible();
  await shopper.goto('/checkout');
  await shopper.getByLabel('Deliver to me').check();
  await shopper.getByLabel('Phone').fill('70 123 456');
  await shopper.getByLabel('Delivery area').selectOption('Beirut');
  await shopper.getByLabel('Street, building, floor').fill('Cedar street 4');
  await shopper
    .getByLabel('Directions for the courier (optional)')
    .fill('Second floor, call before you come up');
  await shopper.getByLabel('Cash on delivery').check();
  await shopper.getByRole('button', { name: 'Place order' }).click();
  await expect(shopper.getByText('Order placed')).toBeVisible();
  const number =
    (await shopper.locator('strong.font-mono').first().textContent()) ?? '';
  await visitor.close();

  // The studio opens it and prints what goes with the parcel.
  await signInAsAdmin(context, baseURL!);
  await page.goto(`/admin/orders?filter=&q=${number}`);
  await page.getByRole('link', { name: number }).first().click();
  await expect(page).toHaveURL(/\/admin\/orders\/[0-9a-f-]{36}/);
  const orderPage = page.url();
  const print = page.getByRole('region', { name: 'Print', exact: true });
  await print.getByRole('link', { name: 'Delivery note' }).click();
  const note = page.getByRole('article', { name: `Delivery note ${number}` });
  await expect(note).toBeVisible();
  await expect(note.locator('svg').first()).toBeVisible();
  for (const text of ['Rana Request', 'Collect on delivery', 'Received by'])
    await expect(note.getByText(text).first()).toBeVisible();
  expect(await pages(page, 'delivery')).toBe(1);
  // On paper: the sheet alone.
  await page.emulateMedia({ media: 'print' });
  await expect(
    page.getByRole('button', { name: 'Print or save as PDF' }),
  ).toBeHidden();
  await expect(page.getByRole('link', { name: 'Forgea — home' })).toBeHidden();
  await expect(note).toBeVisible();
  await page.emulateMedia({ media: null });
  // This copy's words changed by hand.
  await page.getByRole('button', { name: 'Edit this copy' }).click();
  await note.getByText('Rana Request').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' (gift)');
  await expect(note.getByText(/Rana Request.*\(gift\)/)).toBeVisible();
  await page.getByRole('button', { name: 'Done editing' }).click();

  await page.getByRole('link', { name: 'Parcel label' }).click();
  await expect(page.getByRole('article')).toContainText('Handle with care');
  expect(await pages(page, 'label')).toBe(1);
  for (const paper of ['LABEL', 'ROLL', 'A5']) {
    await page.getByLabel('Paper', { exact: true }).selectOption(paper);
    expect(await pages(page, `label-${paper}`)).toBeLessThanOrEqual(2);
  }

  // The studio decides what the courier collects and who keeps the fee: the papers follow.
  // On the delivery note itself, as on the order.
  await page.getByRole('link', { name: 'Delivery note' }).click();
  await expect(note).toBeVisible();
  const money = page.getByRole('region', { name: 'Delivery money' });
  await expect(money.getByText(/The courier collects \$/)).toBeVisible();
  const decide = async (what: string, keeps: string) => {
    await money.getByLabel('What to collect').selectOption({ label: what });
    if (what.startsWith('Collect'))
      await money.getByLabel('Amount to collect (USD)').fill('12.00');
    await money.getByLabel(/^Who delivers/).selectOption({ label: keeps });
    await money.getByRole('button', { name: 'Save' }).click();
  };
  await decide('Collect this amount…', 'Delivery company, it keeps the fee');
  await expect(money.getByText('The courier collects $12.00')).toBeVisible();
  await expect(money.getByText(/The delivery company keeps/)).toBeVisible();
  for (const text of [
    '$12.00',
    'The delivery company keeps',
    'To hand to Forgea',
  ])
    await expect(note.getByText(text).first()).toBeVisible();
  expect(await pages(page, 'delivery-share')).toBe(1);
  await page.getByRole('link', { name: 'Parcel label' }).click();
  await expect(page.getByRole('article')).toContainText('To Forgea');
  expect(await pages(page, 'label-share')).toBe(1);
  await page.goto(orderPage);
  await decide(
    'Already paid: nothing to collect',
    'We deliver it: the fee is Forgea’s',
  );
  await expect(
    money.getByText('Paid: nothing to collect', { exact: true }),
  ).toBeVisible();
  await print.getByRole('link', { name: 'Delivery note' }).click();
  await expect(note.getByText('Paid: nothing to collect')).toBeVisible();
  await page.goto(orderPage);

  // Before its invoice, a proforma; then the invoice, paid, with its receipt.
  await page.goto(orderPage);
  await print.getByRole('link', { name: 'Proforma invoice' }).click();
  await expect(
    page.getByRole('heading', { name: 'Proforma invoice', level: 2 }),
  ).toBeVisible();
  expect(await pages(page, 'proforma')).toBe(1);
  await page.goto(orderPage);
  const invoices = page.getByRole('region', { name: 'Invoices' });
  await invoices.getByRole('button', { name: 'Post the invoice' }).click();
  await expect(
    invoices.getByRole('link', { name: /INV\/\d{4}\/\d{5}/ }),
  ).toBeVisible();
  // A dollar off, as a discount: less to pay.
  const owing = page.getByRole('region', { name: 'Money and shares' });
  await owing.getByRole('button', { name: 'Give a discount' }).click();
  await owing.getByLabel('Take off (USD)').fill('1');
  await owing.getByLabel('Why').fill('Friends');
  await owing.getByRole('button', { name: 'Give the discount' }).click();
  await expect(owing.getByRole('link', { name: 'Friends' })).toBeVisible();
  await page.reload();
  await invoices.getByLabel('How').selectOption('CASH');
  await invoices.getByRole('button', { name: 'Record the payment' }).click();
  await expect(invoices.getByText('Paid', { exact: true })).toBeVisible();
  await print
    .getByRole('link', { name: /^Invoice INV/ })
    .first()
    .click();
  const invoice = page.getByRole('article', { name: /^Invoice INV/ });
  await expect(
    invoice.getByText('Paid', { exact: true }).first(),
  ).toBeVisible();
  await expect(invoice.getByText('Amount due')).toBeVisible();
  expect(await pages(page, 'invoice')).toBe(1);
  await page.goto(orderPage);
  await print
    .getByRole('link', { name: /^Receipt/ })
    .first()
    .click();
  await expect(page.getByRole('article')).toContainText('In words');
  expect(await pages(page, 'receipt')).toBe(1);

  // On the order: more than they owe, someone's share, a cost; what is left is said.
  await page.goto(orderPage);
  const sums = page.getByRole('region', { name: 'Money and shares' });
  await sums.getByRole('button', { name: 'Receive money' }).click();
  await sums.getByLabel('They gave (USD)').fill('10');
  await expect(sums.getByText('$10.00 more than they owe')).toBeVisible();
  await sums.getByRole('radio', { name: 'Cash' }).click();
  await expect(sums.getByRole('radio', { name: 'Cash' })).toBeChecked();
  await sums.getByRole('button', { name: 'Record it' }).click();
  await expect(
    sums.getByRole('link', { name: 'Extra for the delivery' }),
  ).toBeVisible();
  // Its papers, one tap each.
  const recorded = sums.getByRole('region', { name: 'Money recorded' });
  await expect(
    recorded.getByRole('link', { name: /^Print receipt/ }).first(),
  ).toHaveAttribute('href', /^\/admin\/print\/receipt\//);
  await expect(
    recorded.getByRole('link', { name: 'Print invoice' }),
  ).toHaveAttribute('href', /^\/admin\/print\/invoice\//);
  await recorded.getByRole('button', { name: 'Done' }).click();
  await expect(recorded).toHaveCount(0);
  await sums.getByRole('button', { name: 'Give a share' }).click();
  await sums.getByLabel('Who', { exact: true }).selectOption('new');
  await sums.getByLabel('Their name').fill(`Mira ${tag}`);
  await sums.getByLabel('Amount (USD)').fill('6');
  await sums.getByLabel('Paid', { exact: true }).selectOption('CASH');
  await sums.getByRole('button', { name: 'Give the share' }).click();
  await expect(sums.getByText(/brought the customer, paid/)).toBeVisible();
  // From its invoice too.
  await sums.getByRole('link', { name: 'Extra for the delivery' }).click();
  await expect(
    page.getByRole('heading', { name: /^INV\//, level: 1 }),
  ).toBeVisible();
  await sums.getByRole('button', { name: 'Add a cost' }).click();
  await sums.getByLabel('What it is').fill('Screws');
  await sums.getByLabel('It cost (USD)').fill('1.50');
  await sums.getByLabel('Show it on the invoice').check();
  await sums.getByRole('button', { name: 'Add the cost' }).click();
  await expect(sums.getByText(/Screws/)).toBeVisible();
  await sums.getByRole('link', { name: `Mira ${tag}` }).click();
  await expect(
    page.getByRole('heading', { name: `Mira ${tag}`, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(/^Paid \d{4}-/)).toBeVisible();

  // A part bought, and a product made of it.
  await page.goto('/admin/parts/new');
  await page.getByLabel('Name', { exact: true }).fill(`Screw ${tag}`);
  await page.getByLabel('One costs (USD)').fill('0.05');
  await page.getByRole('button', { name: 'Add the part' }).click();
  await expect(page).toHaveURL(/\/admin\/parts\/[0-9a-f-]{36}$/);
  const bought = page.getByRole('region', { name: 'Bought' });
  await bought.getByLabel('How many').fill('100');
  await bought.getByLabel('For all (USD)').fill('5');
  await bought.getByRole('button', { name: 'Put on the shelf' }).click();
  await expect(page.getByText('+100 piece')).toBeVisible();
  await page.goto('/admin/products/new');
  await page.getByLabel('Name', { exact: true }).fill(`Screw pack ${tag}`);
  await page.getByLabel('Description').fill('Ten screws in a small bag.');
  await formPage(page, 'Printing');
  await page.getByLabel('Printed here').uncheck();
  await formPage(page, 'Price');
  const madeOf = page.getByRole('region', { name: 'Made of' });
  await madeOf.getByRole('button', { name: 'Add a part' }).click();
  await madeOf
    .getByLabel('Part 1', { exact: true })
    .selectOption({ label: `Screw ${tag}` });
  await madeOf.getByLabel('How many').fill('10');
  await expect(
    madeOf.getByText('Adds $0.50 to what one piece costs.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);
  await formPage(page, 'Price');
  await expect(madeOf.getByLabel('Part 1', { exact: true })).not.toHaveValue(
    '',
  );
  await page.goto(orderPage);
  await print
    .getByRole('link', { name: /^Receipt/ })
    .first()
    .click();

  // What the studio pays to run: added, paid, undone, deleted.
  await page.goto('/admin/expenses/new');
  await page.getByLabel('Name', { exact: true }).fill(`Hosting ${tag}`);
  await page.getByLabel('Amount (USD)').fill('120');
  await page.getByLabel('Paid', { exact: true }).selectOption('YEAR');
  await page.getByRole('button', { name: 'Add the expense' }).click();
  await expect(page).toHaveURL(/\/admin\/expenses\/[0-9a-f-]{36}$/);
  await page.getByRole('button', { name: 'Book it as paid' }).click();
  const paid = page.getByRole('region', { name: 'Payments' });
  await paid.getByRole('button', { name: 'Undo' }).click();
  await expect(paid.getByText('Not paid yet.')).toBeVisible();
  // Only its own entry of the menu is lit.
  await page.goto('/admin/production/line');
  await expect(
    page
      .getByRole('navigation', { name: 'Dashboard' })
      .locator('[aria-current="page"]'),
  ).toHaveText(['Production line']);
  await page.goto(orderPage);
  await print
    .getByRole('link', { name: /^Receipt/ })
    .first()
    .click();

  // The owner makes the invoice theirs.
  await page.getByRole('link', { name: 'Change this form for good' }).click();
  await expect(
    page.getByRole('heading', { name: 'Printed forms', level: 1 }),
  ).toBeVisible();
  const sheet = page.getByRole('article');
  await page.getByLabel('Name', { exact: true }).fill(`Forgea ${tag}`);
  await expect(sheet.getByText(`Forgea ${tag}`).first()).toBeVisible();
  await page.getByLabel('Where it is').selectOption('center');
  await page.getByRole('tab', { name: 'Invoice' }).click();
  await page.getByText('Every word on it').click();
  await page
    .getByRole('textbox', { name: 'Invoice', exact: true })
    .fill('Facture');
  await page
    .getByRole('textbox', { name: /^Words at the bottom/ })
    .fill('Merci et à bientôt');
  await page.getByLabel('Unit prices').uncheck();
  await expect(
    sheet.getByRole('heading', { name: 'Facture', level: 2 }),
  ).toBeVisible();
  await expect(sheet.getByText('Unit price')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save the forms' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.goto(orderPage);
  await print
    .getByRole('link', { name: /^Invoice INV/ })
    .first()
    .click();
  await expect(
    page.getByRole('heading', { name: 'Facture', level: 2 }),
  ).toBeVisible();
  await expect(page.getByText('Merci et à bientôt')).toBeVisible();
  expect(await pages(page, 'invoice-own')).toBe(1);
  // And back to the standard ones.
  await page.goto('/admin/documents');
  await page.getByRole('button', { name: 'Standard forms' }).click();
  await page.getByRole('button', { name: 'Yes, put them back' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
    'Forgea Lab',
  );
  expect(faults).toEqual([]);
});
