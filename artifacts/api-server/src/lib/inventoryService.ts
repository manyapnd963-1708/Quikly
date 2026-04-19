import { db, inventoryTable, inventoryLogsTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import {
  getInventoryFromCache,
  setInventoryCache,
  incrementInventoryCache,
  decrementInventoryCache,
} from "./redis";
import { logger } from "./logger";

export interface StockItem {
  productId: number;
  quantity: number;
}

export async function getAvailableStock(
  storeId: number,
  productId: number,
): Promise<number> {
  const cached = await getInventoryFromCache(storeId, productId);
  if (cached !== null) return cached;

  const [inv] = await db
    .select()
    .from(inventoryTable)
    .where(
      and(
        eq(inventoryTable.storeId, storeId),
        eq(inventoryTable.productId, productId),
      ),
    );

  if (!inv) return 0;
  const available = inv.quantity - inv.reservedQuantity;
  await setInventoryCache(storeId, productId, available);
  return available;
}

export async function reserveInventory(
  storeId: number,
  items: StockItem[],
  referenceId: string,
): Promise<{ success: boolean; failedProduct?: number }> {
  for (const item of items) {
    const [inv] = await db
      .select()
      .from(inventoryTable)
      .where(
        and(
          eq(inventoryTable.storeId, storeId),
          eq(inventoryTable.productId, item.productId),
        ),
      );

    if (!inv) {
      return { success: false, failedProduct: item.productId };
    }

    const available = inv.quantity - inv.reservedQuantity;
    if (available < item.quantity) {
      logger.warn(
        { storeId, productId: item.productId, requested: item.quantity, available },
        "Insufficient stock for reservation",
      );
      return { success: false, failedProduct: item.productId };
    }

    const [updated] = await db
      .update(inventoryTable)
      .set({
        reservedQuantity: sql`${inventoryTable.reservedQuantity} + ${item.quantity}`,
      })
      .where(
        and(
          eq(inventoryTable.storeId, storeId),
          eq(inventoryTable.productId, item.productId),
          sql`(${inventoryTable.quantity} - ${inventoryTable.reservedQuantity}) >= ${item.quantity}`,
        ),
      )
      .returning();

    if (!updated) {
      return { success: false, failedProduct: item.productId };
    }

    await decrementInventoryCache(storeId, item.productId, item.quantity);

    await db.insert(inventoryLogsTable).values({
      storeId,
      productId: item.productId,
      changeType: "RESERVED",
      quantityBefore: inv.quantity - inv.reservedQuantity,
      quantityAfter: inv.quantity - (inv.reservedQuantity + item.quantity),
      reason: "order_reservation",
      referenceId,
    });
  }

  return { success: true };
}

export async function releaseInventory(
  storeId: number,
  items: StockItem[],
  referenceId: string,
): Promise<void> {
  for (const item of items) {
    await db
      .update(inventoryTable)
      .set({
        reservedQuantity: sql`GREATEST(0, ${inventoryTable.reservedQuantity} - ${item.quantity})`,
      })
      .where(
        and(
          eq(inventoryTable.storeId, storeId),
          eq(inventoryTable.productId, item.productId),
        ),
      );

    await incrementInventoryCache(storeId, item.productId, item.quantity);

    await db.insert(inventoryLogsTable).values({
      storeId,
      productId: item.productId,
      changeType: "RELEASED",
      quantityBefore: 0,
      quantityAfter: item.quantity,
      reason: "order_cancelled",
      referenceId,
    });
  }
}

export async function deductInventory(
  storeId: number,
  items: StockItem[],
  referenceId: string,
): Promise<void> {
  for (const item of items) {
    await db
      .update(inventoryTable)
      .set({
        quantity: sql`${inventoryTable.quantity} - ${item.quantity}`,
        reservedQuantity: sql`GREATEST(0, ${inventoryTable.reservedQuantity} - ${item.quantity})`,
      })
      .where(
        and(
          eq(inventoryTable.storeId, storeId),
          eq(inventoryTable.productId, item.productId),
        ),
      );

    await db.insert(inventoryLogsTable).values({
      storeId,
      productId: item.productId,
      changeType: "DEDUCTED",
      quantityBefore: 0,
      quantityAfter: 0,
      reason: "order_fulfilled",
      referenceId,
    });
  }
}

export async function restockInventory(
  storeId: number,
  productId: number,
  quantity: number,
  reason = "manual_restock",
): Promise<void> {
  const [inv] = await db
    .select()
    .from(inventoryTable)
    .where(
      and(
        eq(inventoryTable.storeId, storeId),
        eq(inventoryTable.productId, productId),
      ),
    );

  if (inv) {
    await db
      .update(inventoryTable)
      .set({ quantity: sql`${inventoryTable.quantity} + ${quantity}` })
      .where(
        and(
          eq(inventoryTable.storeId, storeId),
          eq(inventoryTable.productId, productId),
        ),
      );
  } else {
    await db.insert(inventoryTable).values({
      storeId,
      productId,
      quantity,
      reservedQuantity: 0,
    });
  }

  await incrementInventoryCache(storeId, productId, quantity);

  await db.insert(inventoryLogsTable).values({
    storeId,
    productId,
    changeType: "RESTOCKED",
    quantityBefore: inv?.quantity ?? 0,
    quantityAfter: (inv?.quantity ?? 0) + quantity,
    reason,
  });
}
