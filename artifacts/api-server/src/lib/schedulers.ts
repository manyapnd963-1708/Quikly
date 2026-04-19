import cron from "node-cron";
import { db, couponsTable, cartsTable, cartItemsTable, ordersTable, inventoryTable } from "@workspace/db";
import { eq, lt, sql, and } from "drizzle-orm";
import { logger } from "./logger";
import { releaseInventory } from "./inventoryService";

export function startSchedulers(): void {
  cron.schedule("*/10 * * * *", async () => {
    try {
      const expired = await db
        .update(couponsTable)
        .set({ isActive: false })
        .where(
          and(
            eq(couponsTable.isActive, true),
            lt(couponsTable.expiresAt, new Date()),
          ),
        )
        .returning();

      if (expired.length > 0) {
        logger.info({ count: expired.length }, "Expired coupons deactivated");
      }
    } catch (err) {
      logger.error({ err }, "Coupon expiry scheduler failed");
    }
  });

  cron.schedule("*/5 * * * *", async () => {
    try {
      const staleTime = new Date(Date.now() - 5 * 60 * 1000);

      const pendingOrders = await db
        .select()
        .from(ordersTable)
        .where(
          and(
            eq(ordersTable.status, "PAYMENT_PENDING"),
            lt(ordersTable.createdAt, staleTime),
          ),
        );

      for (const order of pendingOrders) {
        const items = await db
          .select()
          .from(cartItemsTable)
          .where(eq(cartItemsTable.cartId, order.id));

        await db
          .update(ordersTable)
          .set({ status: "CANCELLED", cancelReason: "Payment timeout - auto released" })
          .where(eq(ordersTable.id, order.id));

        logger.info({ orderId: order.id, orderNumber: order.orderNumber }, "Auto-cancelled due to payment timeout");
      }
    } catch (err) {
      logger.error({ err }, "Payment timeout scheduler failed");
    }
  });

  cron.schedule("*/15 * * * *", async () => {
    try {
      const expiredCarts = await db
        .select()
        .from(cartsTable)
        .where(
          and(
            lt(cartsTable.expiresAt, new Date()),
            sql`${cartsTable.expiresAt} IS NOT NULL`,
          ),
        );

      for (const cart of expiredCarts) {
        await db.delete(cartItemsTable).where(eq(cartItemsTable.cartId, cart.id));
        await db.delete(cartsTable).where(eq(cartsTable.id, cart.id));
      }

      if (expiredCarts.length > 0) {
        logger.info({ count: expiredCarts.length }, "Abandoned carts cleaned up");
      }
    } catch (err) {
      logger.error({ err }, "Cart cleanup scheduler failed");
    }
  });

  cron.schedule("0 * * * *", async () => {
    try {
      const lowStock = await db
        .select()
        .from(inventoryTable)
        .where(
          sql`${inventoryTable.quantity} - ${inventoryTable.reservedQuantity} <= ${inventoryTable.lowStockThreshold}`,
        );

      if (lowStock.length > 0) {
        logger.warn({ count: lowStock.length, items: lowStock.map(i => ({ storeId: i.storeId, productId: i.productId, qty: i.quantity - i.reservedQuantity })) }, "Low stock alert");
      }
    } catch (err) {
      logger.error({ err }, "Low stock alert scheduler failed");
    }
  });

  logger.info("Background schedulers started: coupon expiry, payment timeout, cart cleanup, low stock alert");
}
