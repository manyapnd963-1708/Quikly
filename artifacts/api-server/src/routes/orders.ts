import { Router, type IRouter } from "express";
import {
  db,
  ordersTable,
  orderItemsTable,
  orderStatusHistoryTable,
  paymentsTable,
  deliveryAssignmentsTable,
  inventoryTable,
  cartItemsTable,
} from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth";
import { transitionOrderStatus } from "../lib/orderOrchestrator";
import { releaseInventory } from "../lib/inventoryService";
import { processRefund } from "../lib/mockPayment";
import { createAuditLog } from "../lib/audit";

const router: IRouter = Router();

router.get("/orders/:id", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const orderId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, orderId));

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  if (order.userId !== req.user!.userId && req.user!.role !== "admin") {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const items = await db
    .select()
    .from(orderItemsTable)
    .where(eq(orderItemsTable.orderId, orderId));

  const history = await db
    .select()
    .from(orderStatusHistoryTable)
    .where(eq(orderStatusHistoryTable.orderId, orderId))
    .orderBy(orderStatusHistoryTable.createdAt);

  const [payment] = await db
    .select()
    .from(paymentsTable)
    .where(eq(paymentsTable.orderId, orderId));

  const [assignment] = await db
    .select()
    .from(deliveryAssignmentsTable)
    .where(eq(deliveryAssignmentsTable.orderId, orderId))
    .orderBy(desc(deliveryAssignmentsTable.createdAt));

  res.json({ order, items, history, payment, assignment });
});

router.post("/orders/:id/cancel", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const orderId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
  const { reason } = req.body;

  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, orderId));

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  if (order.userId !== req.user!.userId && req.user!.role !== "admin") {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const nonCancellable = ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"];
  if (nonCancellable.includes(order.status)) {
    res.status(409).json({
      error: `Cannot cancel order in status: ${order.status}`,
    });
    return;
  }

  const result = await transitionOrderStatus(
    orderId,
    "CANCELLED",
    reason ?? "Customer cancelled",
    String(req.user!.userId),
  );

  if (!result.success) {
    res.status(409).json({ error: result.error });
    return;
  }

  const items = await db
    .select()
    .from(orderItemsTable)
    .where(eq(orderItemsTable.orderId, orderId));

  await releaseInventory(
    order.storeId,
    items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    order.orderNumber,
  );

  const [payment] = await db
    .select()
    .from(paymentsTable)
    .where(eq(paymentsTable.orderId, orderId));

  if (payment?.status === "SUCCESS") {
    const refundResult = await processRefund(
      payment.gatewayTransactionId ?? "",
      parseFloat(payment.amount as string),
      orderId,
    );

    await db
      .update(paymentsTable)
      .set({
        refundAmount: payment.amount,
        refundStatus: "REFUNDED",
        refundedAt: new Date(),
      })
      .where(eq(paymentsTable.orderId, orderId));
  }

  await createAuditLog({
    entityType: "order",
    entityId: orderId,
    action: "CANCELLED",
    actorId: req.user!.userId,
    metadata: { reason },
  });

  res.json({ success: true, message: "Order cancelled and inventory released" });
});

router.get("/orders/:id/track", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const orderId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  const [order] = await db.select().from(ordersTable).where(eq(ordersTable.id, orderId));

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  const [assignment] = await db
    .select()
    .from(deliveryAssignmentsTable)
    .where(eq(deliveryAssignmentsTable.orderId, orderId))
    .orderBy(desc(deliveryAssignmentsTable.createdAt));

  res.json({
    orderId,
    orderNumber: order.orderNumber,
    status: order.status,
    estimatedDeliveryAt: order.estimatedDeliveryAt,
    deliveredAt: order.deliveredAt,
    assignment: assignment
      ? {
          partnerId: assignment.partnerId,
          status: assignment.status,
          assignedAt: assignment.assignedAt,
          pickedUpAt: assignment.pickedUpAt,
        }
      : null,
  });
});

export default router;
