import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * The studio quotes a custom request the one way there is: from the request's page, a
 * quotation written in the builder (filled in with what they asked for), sent from there. The
 * page must be the request's dashboard page. Returns the quotation's number.
 */
export async function quoteRequest(
  admin: Page,
  {
    unitPrice,
    phone = '70 123 456',
    note,
    payment = 'Money transfer to our number',
  }: {
    unitPrice: string;
    phone?: string;
    note?: string;
    payment?: 'Money transfer to our number' | 'Cash on delivery';
  },
): Promise<string> {
  await admin
    .getByRole('region', { name: 'Quotations' })
    .getByRole('link', { name: 'Write a quotation' })
    .click();
  await expect(admin).toHaveURL(/\/admin\/quotations\/new\?request=/);
  await expect(admin.getByLabel('Customer email')).toHaveValue(/@/);
  await admin.getByLabel('Phone').fill(phone);
  await admin.getByLabel('Payment').selectOption({ label: payment });
  await admin.getByLabel('Unit price').fill(unitPrice);
  if (note)
    await admin.getByLabel('Note for the customer (optional)').fill(note);
  await admin.getByRole('button', { name: 'Create the quotation' }).click();
  await expect(admin).toHaveURL(/\/admin\/quotations\/[0-9a-f-]{36}$/);
  const number = /Q-\d{4}-\d{4}/.exec(
    (await admin.getByRole('heading', { level: 1 }).textContent()) ?? '',
  )![0];
  await admin.getByRole('button', { name: 'Send to the customer' }).click();
  // Sending writes the whole quotation email: slower when the full suite runs at once.
  await expect(
    admin.getByRole('button', { name: 'Send it again' }),
  ).toBeVisible({ timeout: 15_000 });
  return number;
}

/** The customer opens the request's quotation and accepts it: the order is placed. */
export async function acceptRequestQuotation(
  customer: Page,
  requestUrl: string,
  quotation: string,
): Promise<string> {
  await customer.goto(requestUrl);
  await customer
    .getByRole('link', { name: `Open quotation ${quotation} to accept it` })
    .click();
  await customer
    .getByRole('button', { name: 'Accept and place the order' })
    .click();
  await expect(customer.getByText('Order placed')).toBeVisible();
  return (
    (await customer.locator('strong.font-mono').first().textContent()) ?? ''
  ).trim();
}
