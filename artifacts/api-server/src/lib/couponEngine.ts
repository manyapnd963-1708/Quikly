import { db, couponsTable, couponUsagesTable, ordersTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { logger } from "./logger";

export interface CouponValidationResult {
  valid: boolean;
  discount: number;
  reason?: string;
  coupon?: typeof couponsTable.$inferSelect;
}

export async function validateCoupon(
  code: string,
  userId: number,
  cartTotal: number,
): Promise<CouponValidationResult> {
  const [coupon] = await db
    .select()
    .from(couponsTable)
    .where(and(eq(couponsTable.code, code.toUpperCase()), eq(couponsTable.isActive, true)));

  if (!coupon) {
    return { valid: false, discount: 0, reason: "Coupon not found or inactive" };
  }

  if (new Date() > coupon.expiresAt) {
    return { valid: false, discount: 0, reason: "Coupon has expired" };
  }

  if (
    coupon.usageLimit !== null &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    return { valid: false, discount: 0, reason: "Coupon usage limit reached" };
  }

  const minAmount = parseFloat(coupon.minOrderAmount as string);
  if (cartTotal < minAmount) {
    return {
      valid: false,
      discount: 0,
      reason: `Minimum order amount ₹${minAmount} required`,
    };
  }

  const userUsages = await db
    .select()
    .from(couponUsagesTable)
    .where(
      and(
        eq(couponUsagesTable.couponId, coupon.id),
        eq(couponUsagesTable.userId, userId),
      ),
    );

  if (userUsages.length >= coupon.perUserLimit) {
    return { valid: false, discount: 0, reason: "You have already used this coupon" };
  }

  if (coupon.isFirstOrderOnly) {
    const existingOrders = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.userId, userId));

    if (existingOrders.length > 0) {
      return {
        valid: false,
        discount: 0,
        reason: "This coupon is valid for first order only",
      };
    }
  }

  let discount = 0;
  const discountValue = parseFloat(coupon.discountValue as string);

  if (coupon.discountType === "PERCENTAGE") {
    discount = (cartTotal * discountValue) / 100;
    if (coupon.maxDiscountAmount) {
      discount = Math.min(discount, parseFloat(coupon.maxDiscountAmount as string));
    }
  } else if (coupon.discountType === "FLAT") {
    discount = Math.min(discountValue, cartTotal);
  }

  discount = Math.round(discount * 100) / 100;

  return { valid: true, discount, coupon };
}

export async function recordCouponUsage(
  couponId: number,
  userId: number,
  orderId: number,
  discountApplied: number,
): Promise<void> {
  await db.insert(couponUsagesTable).values({
    couponId,
    userId,
    orderId,
    discountApplied: discountApplied.toString(),
  });

  await db
    .update(couponsTable)
    .set({ usedCount: sql`${couponsTable.usedCount} + 1` })
    .where(eq(couponsTable.id, couponId));
}
