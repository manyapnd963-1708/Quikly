import { db, ordersTable, orderStatusHistoryTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";
import { createAuditLog } from "./audit";

export type OrderStatus =
  | "CREATED"
  | "PAYMENT_PENDING"
  | "CONFIRMED"
  | "PICKING"
  | "PACKED"
  | "RIDER_ASSIGNED"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  CREATED: ["PAYMENT_PENDING", "CANCELLED"],
  PAYMENT_PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PICKING", "CANCELLED"],
  PICKING: ["PACKED", "CANCELLED"],
  PACKED: ["RIDER_ASSIGNED", "CANCELLED"],
  RIDER_ASSIGNED: ["OUT_FOR_DELIVERY", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

export async function transitionOrderStatus(
  orderId: number,
  toStatus: OrderStatus,
  note?: string,
  actorId?: string,
): Promise<{ success: boolean; error?: string }> {
  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, orderId));

  if (!order) {
    return { success: false, error: "Order not found" };
  }

  const currentStatus = order.status as OrderStatus;
  const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];

  if (!allowed.includes(toStatus)) {
    return {
      success: false,
      error: `Cannot transition from ${currentStatus} to ${toStatus}`,
    };
  }

  const updateData: Partial<typeof ordersTable.$inferInsert> = {
    status: toStatus,
  };

  if (toStatus === "DELIVERED") {
    updateData.deliveredAt = new Date();
    updateData.paymentStatus = "PAID";
  }
  if (toStatus === "CANCELLED") {
    updateData.cancelledAt = new Date();
    if (note) updateData.cancelReason = note;
  }

  await db.update(ordersTable).set(updateData).where(eq(ordersTable.id, orderId));

  await db.insert(orderStatusHistoryTable).values({
    orderId,
    fromStatus: currentStatus,
    toStatus,
    note,
    createdBy: actorId ?? "system",
  });

  await createAuditLog({
    entityType: "order",
    entityId: orderId,
    action: `STATUS_CHANGED_${toStatus}`,
    actorId,
    beforeState: { status: currentStatus },
    afterState: { status: toStatus },
  });

  logger.info({ orderId, from: currentStatus, to: toStatus }, "Order status transitioned");

  return { success: true };
}

export function isTerminalStatus(status: OrderStatus): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}
