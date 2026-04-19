import { Router, type IRouter } from "express";
import { db, cartsTable, cartItemsTable, productsTable, ordersTable, orderItemsTable, paymentsTable, usersTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth";
import { reserveInventory, releaseInventory, deductInventory } from "../lib/inventoryService";
import { validateCoupon, recordCouponUsage } from "../lib/couponEngine";
import { calculatePricing } from "../lib/pricing";
import { transitionOrderStatus } from "../lib/orderOrchestrator";
import { processPayment, type PaymentMethod } from "../lib/mockPayment";
import { assignNearestRider } from "../lib/deliveryAssigner";
import { findBestStore } from "../lib/storeAllocator";
import { estimateDeliveryMinutes } from "../lib/geo";
import { createAuditLog } from "../lib/audit";
import { logger } from "../lib/logger";
import { v4 as uuidv4 } from "uuid";

const router: IRouter = Router();

router.post("/checkout/initiate", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { addressId, paymentMethod, couponCode, userLat, userLng, userPincode } = req.body;

  if (!paymentMethod) {
    res.status(400).json({ error: "paymentMethod is required" });
    return;
  }

  const userId = req.user!.userId;

  const [cart] = await db
    .select()
    .from(cartsTable)
    .where(eq(cartsTable.userId, userId));

  if (!cart) {
    res.status(400).json({ error: "Cart is empty" });
    return;
  }

  const cartItems = await db
    .select({
      productId: cartItemsTable.productId,
      quantity: cartItemsTable.quantity,
      priceAtAdd: cartItemsTable.priceAtAdd,
      productName: productsTable.name,
      productSku: productsTable.sku,
      productMrp: productsTable.mrp,
      productSellingPrice: productsTable.sellingPrice,
    })
    .from(cartItemsTable)
    .leftJoin(productsTable, eq(cartItemsTable.productId, productsTable.id))
    .where(eq(cartItemsTable.cartId, cart.id));

  if (cartItems.length === 0) {
    res.status(400).json({ error: "Cart is empty" });
    return;
  }

  const stockItems = cartItems.map((i) => ({
    productId: i.productId,
    quantity: i.quantity,
  }));

  const lat = userLat ?? 28.6139;
  const lng = userLng ?? 77.209;
  const pincode = userPincode ?? "110001";

  const storeResult = await findBestStore(lat, lng, pincode, stockItems);

  if (!storeResult.store) {
    res.status(409).json({
      error: storeResult.reason ?? "No stores available for your location",
    });
    return;
  }

  const store = storeResult.store;
  const subTotal = cartItems.reduce(
    (sum, i) => sum + parseFloat(i.priceAtAdd as string) * i.quantity,
    0,
  );

  let discount = 0;
  let couponId: number | undefined;

  if (couponCode) {
    const couponResult = await validateCoupon(couponCode, userId, subTotal);
    if (!couponResult.valid) {
      res.status(400).json({ error: couponResult.reason });
      return;
    }
    discount = couponResult.discount;
    couponId = couponResult.coupon?.id;
  }

  const pricing = calculatePricing(subTotal, discount);

  const referenceId = uuidv4();
  const reserveResult = await reserveInventory(store.storeId, stockItems, referenceId);

  if (!reserveResult.success) {
    res.status(409).json({
      error: "Insufficient stock",
      productId: reserveResult.failedProduct,
    });
    return;
  }

  const orderNumber = `ZPT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const [order] = await db
    .insert(ordersTable)
    .values({
      orderNumber,
      userId,
      storeId: store.storeId,
      deliveryAddressId: addressId,
      status: "PAYMENT_PENDING",
      subTotal: pricing.subTotal.toFixed(2),
      deliveryFee: pricing.deliveryFee.toFixed(2),
      platformFee: pricing.platformFee.toFixed(2),
      surgeFee: pricing.surgeFee.toFixed(2),
      discount: pricing.discount.toFixed(2),
      totalAmount: pricing.totalAmount.toFixed(2),
      couponCode: couponCode?.toUpperCase(),
      paymentMethod,
    })
    .returning();

  for (const item of cartItems) {
    await db.insert(orderItemsTable).values({
      orderId: order.id,
      productId: item.productId,
      productName: item.productName ?? "",
      productSku: item.productSku ?? "",
      quantity: item.quantity,
      unitPrice: item.priceAtAdd,
      totalPrice: (parseFloat(item.priceAtAdd as string) * item.quantity).toFixed(2),
    });
  }

  await db.insert(paymentsTable).values({
    orderId: order.id,
    userId,
    method: paymentMethod,
    status: "PENDING",
    amount: pricing.totalAmount.toFixed(2),
  });

  await createAuditLog({
    entityType: "order",
    entityId: order.id,
    action: "CREATED",
    actorId: userId,
    afterState: { orderNumber, storeId: store.storeId, totalAmount: pricing.totalAmount },
  });

  const paymentResult = await processPayment(paymentMethod as PaymentMethod, pricing.totalAmount, order.id);

  const [payment] = await db
    .select()
    .from(paymentsTable)
    .where(eq(paymentsTable.orderId, order.id));

  if (paymentResult.success) {
    await db
      .update(paymentsTable)
      .set({
        status: "SUCCESS",
        gatewayTransactionId: paymentResult.transactionId,
        gatewayResponse: paymentResult.gatewayResponse,
        processedAt: new Date(),
      })
      .where(eq(paymentsTable.orderId, order.id));

    await transitionOrderStatus(order.id, "CONFIRMED", "Payment successful", String(userId));

    if (couponId) {
      await recordCouponUsage(couponId, userId, order.id, discount);
    }

    await deductInventory(store.storeId, stockItems, order.orderNumber);

    await db.delete(cartItemsTable).where(eq(cartItemsTable.cartId, cart.id));

    const etaMins = estimateDeliveryMinutes(store.distanceKm, store.avgPickingTimeMins, store.avgPackingTimeMins);
    const estimatedAt = new Date(Date.now() + etaMins * 60 * 1000);

    await db
      .update(ordersTable)
      .set({ estimatedDeliveryAt: estimatedAt })
      .where(eq(ordersTable.id, order.id));

    await transitionOrderStatus(order.id, "PICKING", "Order picking started");

    setTimeout(async () => {
      try {
        await transitionOrderStatus(order.id, "PACKED", "Order packed");
        await assignNearestRider(order.id, store.lat, store.lng, pincode);
        await transitionOrderStatus(order.id, "OUT_FOR_DELIVERY", "Rider picked up order");
      } catch (err) {
        logger.error({ err, orderId: order.id }, "Background delivery assignment failed");
      }
    }, 3000);

    logger.info({ orderId: order.id, orderNumber, totalAmount: pricing.totalAmount }, "Order placed successfully");

    res.status(201).json({
      success: true,
      order: {
        id: order.id,
        orderNumber,
        status: "CONFIRMED",
        totalAmount: pricing.totalAmount,
        estimatedDeliveryMinutes: etaMins,
        estimatedDeliveryAt: estimatedAt,
        payment: {
          status: "SUCCESS",
          transactionId: paymentResult.transactionId,
          method: paymentMethod,
        },
      },
    });
  } else {
    await db
      .update(paymentsTable)
      .set({
        status: "FAILED",
        failureReason: paymentResult.failureReason,
        gatewayResponse: paymentResult.gatewayResponse,
      })
      .where(eq(paymentsTable.orderId, order.id));

    await releaseInventory(store.storeId, stockItems, referenceId);

    await transitionOrderStatus(
      order.id,
      "CANCELLED",
      `Payment failed: ${paymentResult.failureReason}`,
      String(userId),
    );

    logger.warn({ orderId: order.id, reason: paymentResult.failureReason }, "Order cancelled due to payment failure");

    res.status(402).json({
      success: false,
      error: "Payment failed",
      reason: paymentResult.failureReason,
      orderId: order.id,
    });
  }
});

router.post("/checkout/retry-payment/:orderId", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const orderId = parseInt(Array.isArray(req.params.orderId) ? req.params.orderId[0] : req.params.orderId, 10);
  const { paymentMethod } = req.body;

  const [order] = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.id, orderId), eq(ordersTable.userId, req.user!.userId)));

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  if (order.status !== "PAYMENT_PENDING") {
    res.status(409).json({ error: `Cannot retry payment for order in status: ${order.status}` });
    return;
  }

  const amount = parseFloat(order.totalAmount as string);
  const method = (paymentMethod ?? order.paymentMethod) as PaymentMethod;

  const result = await processPayment(method, amount, orderId);

  if (result.success) {
    await db
      .update(paymentsTable)
      .set({ status: "SUCCESS", gatewayTransactionId: result.transactionId, processedAt: new Date() })
      .where(eq(paymentsTable.orderId, orderId));

    await transitionOrderStatus(orderId, "CONFIRMED", "Payment retry successful");

    res.json({ success: true, transactionId: result.transactionId });
  } else {
    res.status(402).json({ success: false, error: result.failureReason });
  }
});

export default router;
