import { createHash, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ExpiredSessionsCleaner } from '../src/auth/expired-sessions-cleaner.js';
import { AbandonedCartsCleaner } from '../src/cart/abandoned-carts-cleaner.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import { UnusedLogosCleaner } from '../src/text-studio/unused-logos-cleaner.js';
import { createProduct, signedInAs } from './commerce-helpers.js';
import { createApp } from './create-app.js';
import { createStudio, placeOrder } from './studio-helpers.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The daily clean-ups delete only what can never be used again. */
describe('Clean-ups (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());

  it('removes sessions a day past expiry; keeps recent and revoked-but-live ones', async () => {
    const { user } = await signedInAs(app, Role.CUSTOMER);
    const now = new Date();
    const session = (expiresAt: Date, revokedAt: Date | null = null) =>
      prisma.session.create({
        data: {
          userId: user.id,
          tokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
          familyId: randomUUID(),
          expiresAt,
          revokedAt,
        },
      });
    const old = await session(new Date(now.getTime() - 2 * DAY));
    const justExpired = await session(new Date(now.getTime() - HOUR));
    const revoked = await session(new Date(now.getTime() + DAY), now);

    expect(await app.get(ExpiredSessionsCleaner).run(now)).toBeGreaterThan(0);
    const left = await prisma.session.findMany({
      where: { id: { in: [old.id, justExpired.id, revoked.id] } },
      select: { id: true },
    });
    expect(left.map((s) => s.id).sort()).toEqual(
      [justExpired.id, revoked.id].sort(),
    );
  });

  it("removes visitors' carts untouched for 30 days, never a customer's", async () => {
    const { user } = await signedInAs(app, Role.CUSTOMER);
    const now = new Date();
    const longAgo = new Date(now.getTime() - 31 * DAY);
    const oldGuest = await prisma.cart.create({ data: { updatedAt: longAgo } });
    const freshGuest = await prisma.cart.create({ data: {} });
    const oldCustomer = await prisma.cart.create({
      data: { userId: user.id, updatedAt: longAgo },
    });

    await app.get(AbandonedCartsCleaner).run(now);
    const left = await prisma.cart.findMany({
      where: { id: { in: [oldGuest.id, freshGuest.id, oldCustomer.id] } },
      select: { id: true },
    });
    expect(left.map((c) => c.id).sort()).toEqual(
      [freshGuest.id, oldCustomer.id].sort(),
    );
  });

  it("removes customers' own logos no cart or order uses, a day after they were brought", async () => {
    const studio = await createStudio(app);
    const customer = await signedInAs(app, Role.CUSTOMER);
    const order = await placeOrder(
      app,
      customer.cookie,
      studio,
      { size: 'standard', colour: 'red', quantity: 1 },
      { paymentMethod: 'COD', delivery: false },
    );
    const now = new Date();
    const logo = (createdAt: Date) =>
      prisma.customerLogo.create({
        data: { outline: [], points: 3, createdAt },
      });
    const longAgo = new Date(now.getTime() - 2 * DAY);
    const unused = await logo(longAgo);
    const inCart = await logo(longAgo);
    const inOrder = await logo(longAgo);
    const fresh = await logo(new Date(now.getTime() - HOUR));
    // A visitor's keychain with it in their cart, and a slot of an order printed with the other.
    const cart = await prisma.cart.create({ data: {} });
    await prisma.cartItem.create({
      data: {
        cartId: cart.id,
        productId: (await createProduct(app)).id,
        quantity: 1,
        design: { text: 'Mia', logoId: inCart.id },
      },
    });
    await prisma.orderItem.updateMany({
      where: { orderId: order.id },
      data: { slots: [{ id: 'front', choice: { logoId: inOrder.id } }] },
    });

    expect(await app.get(UnusedLogosCleaner).run(now)).toBeGreaterThan(0);
    const left = await prisma.customerLogo.findMany({
      where: { id: { in: [unused.id, inCart.id, inOrder.id, fresh.id] } },
      select: { id: true },
    });
    expect(left.map((l) => l.id).sort()).toEqual(
      [inCart.id, inOrder.id, fresh.id].sort(),
    );
  });
});
