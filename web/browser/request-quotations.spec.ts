import { signInAsAdmin } from './admin-session';
import { expect, newVisitor, test } from './fixtures';
import { signUp } from './sign-up';

test.skip(({ isMobile }) => isMobile, 'Back-office flow: one run is enough');

test('a request is answered by a quotation, sent from its page and from its lead; the customer accepts it there', async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const faults: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') faults.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => faults.push(`crash: ${e.message}`));
  const tag = Date.now().toString(36);
  const visitor = await newVisitor(browser);
  const shopper = await visitor.newPage();
  await signUp(shopper, '/custom');
  const ask = async (title: string) => {
    await shopper.goto('/custom');
    await shopper.getByLabel(/What is it/i).fill(title);
    await shopper
      .getByLabel(/Describe|Tell us/i)
      .first()
      .fill('A board with our name on it, black and gold, for the shop.');
    await shopper.getByRole('button', { name: /Send/ }).click();
    await expect(shopper).toHaveURL(/\/requests\/CR-/);
    return /CR-[0-9A-Z]+/.exec(shopper.url())![0];
  };
  const number = await ask(`Shop board ${tag}`);

  // From the request: a quotation, filled in with what they asked for.
  await signInAsAdmin(context, baseURL!);
  await page.goto(`/admin/requests?filter=&q=${number}`);
  await page
    .getByRole('link', { name: `Shop board ${tag}` })
    .first()
    .click();
  await expect(page).toHaveURL(/\/admin\/requests\/[0-9a-f-]{36}/);
  const requestPage = page.url();
  const panel = page.getByRole('region', { name: 'Quotations' });
  await panel.getByRole('link', { name: 'Write a quotation' }).click();
  await expect(page.getByLabel('Description')).toHaveValue(`Shop board ${tag}`);
  await expect(page.getByLabel('Customer email')).toHaveValue(/@example\.com$/);
  await page.getByLabel('Phone').fill('70 111 222');
  await page.getByLabel('Unit price').fill('60.00');
  await page.getByRole('button', { name: 'Create the quotation' }).click();
  await expect(page).toHaveURL(/\/admin\/quotations\/[0-9a-f-]{36}$/);
  const quotation = (await page
    .getByRole('heading', { level: 1 })
    .textContent())!.trim();
  // Linked to both, and each opens from it.
  const related = page.getByRole('navigation', { name: 'Related' });
  await expect(
    related.getByRole('link', { name: `Request ${number}` }),
  ).toBeVisible();
  await related.getByRole('link', { name: /^Lead/ }).click();

  // On its lead, pressing Quoted offers to send what is ready.
  await expect(page).toHaveURL(/\/admin\/leads\/[0-9a-f-]{36}/);
  await expect(panel.getByRole('link', { name: quotation })).toBeVisible();
  await page.getByRole('button', { name: 'Quoted', exact: true }).click();
  const asking = page.getByRole('group', { name: 'Send the quotation' });
  await expect(asking).toContainText(
    `Quotation ${quotation} ($60.00) is ready`,
  );
  await asking.getByRole('button', { name: /^Send it/ }).click();
  await expect(
    page.getByText(`Quotation ${quotation} sent ($60.00): moved to Quoted.`),
  ).toBeVisible({ timeout: 15_000 });

  // The request is quoted by it; its own price form is away while it stands.
  await page.goto(requestPage);
  await expect(page.getByText('Quote ready').first()).toBeVisible();
  await expect(page.getByText(`By quotation ${quotation}`)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Send the quote' }),
  ).toHaveCount(0);
  await panel.getByRole('button', { name: `Send ${quotation} again` }).click();
  await expect(panel.getByText('Saved', { exact: true })).toBeVisible({
    timeout: 15_000,
  });

  // The customer goes from the request to the quotation, and accepts.
  await shopper.goto(`/requests/${number}`);
  await shopper
    .getByRole('link', { name: `Open quotation ${quotation} to accept it` })
    .click();
  await shopper
    .getByRole('button', { name: 'Accept and place the order' })
    .click();
  await expect(shopper.getByText('Order placed')).toBeVisible();
  await page.goto(requestPage);
  await expect(page.getByText(/Accepted: order FG-/)).toBeVisible();

  // One written on its own is linked afterwards, from the quotation.
  const second = await ask(`Second board ${tag}`);
  const email = await page
    .getByText(/request-\d+-.*@example\.com/)
    .first()
    .textContent();
  await page.goto('/admin/quotations/new');
  // Typed again if the page wasn't ready for it.
  await expect(async () => {
    const field = page.getByLabel('Customer email');
    await field.fill(/request-[\w-]+@example\.com/.exec(email!)![0]);
    // Leaving the email looks the customer up and fills an empty name and phone: typed after
    // its answer, or it lands between selecting the phone and typing it (both are kept).
    const looked = page.waitForResponse(
      (r) => r.url().includes('/admin/quotations/lookup'),
      { timeout: 8_000 },
    );
    await field.blur();
    await looked;
    await page.getByLabel('Name for the order').fill('Rana Request');
    await page.getByLabel('Phone').fill('70 111 222');
    await page.getByLabel('Description').fill('Second board');
    await page.getByLabel('Unit price').fill('40.00');
    await page.getByRole('button', { name: 'Create the quotation' }).click();
    await expect(page).toHaveURL(/\/admin\/quotations\/[0-9a-f-]{36}$/, {
      timeout: 8_000,
    });
  }).toPass({ timeout: 45_000 });
  const what = page.getByRole('region', { name: 'What it is for' });
  const option = what.locator('option').filter({ hasText: second });
  await what
    .getByLabel('Lead or custom request')
    .selectOption((await option.getAttribute('value'))!);
  await what.getByRole('button', { name: 'Link it' }).click();
  await expect(
    related.getByRole('link', { name: `Request ${second}` }),
  ).toBeVisible();
  await related.getByRole('link', { name: `Request ${second}` }).click();
  await expect(panel.getByText('ready, not sent')).toBeVisible();
  await visitor.close();
  expect(faults).toEqual([]);
});
