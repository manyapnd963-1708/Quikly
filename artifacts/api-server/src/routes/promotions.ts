import { Router, type IRouter } from "express";
import { db, couponsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth";
import { validateCoupon } from "../lib/couponEngine";
import { createAuditLog } from "../lib/audit";

const router: IRouter = Router();

router.get("/promotions/coupons", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const coupons = await db
    .select({
      id: couponsTable.id,
      code: couponsTable.code,
      description: couponsTable.description,
      discountType: couponsTable.discountType,
      discountValue: couponsTable.discountValue,
      minOrderAmount: couponsTable.minOrderAmount,
      maxDiscountAmount: couponsTable.maxDiscountAmount,
      isFirstOrderOnly: couponsTable.isFirstOrderOnly,
      expiresAt: couponsTable.expiresAt,
    })
    .from(couponsTable)
    .where(eq(couponsTable.isActive, true));

  res.json(coupons);
});

router.post("/promotions/coupons/validate", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { code, cartTotal } = req.body;

  if (!code || !cartTotal) {
    res.status(400).json({ error: "code and cartTotal are required" });
    return;
  }

  const result = await validateCoupon(code, req.user!.userId, cartTotal);
  res.json(result);
});

router.post("/admin/promotions/coupons", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const {
    code,
    description,
    discountType,
    discountValue,
    minOrderAmount,
    maxDiscountAmount,
    usageLimit,
    perUserLimit,
    isFirstOrderOnly,
    expiresAt,
  } = req.body;

  if (!code || !discountType || !discountValue || !expiresAt) {
    res.status(400).json({ error: "code, discountType, discountValue, expiresAt are required" });
    return;
  }

  const [coupon] = await db
    .insert(couponsTable)
    .values({
      code: code.toUpperCase(),
      description: description ?? "",
      discountType,
      discountValue: discountValue.toString(),
      minOrderAmount: minOrderAmount?.toString() ?? "0",
      maxDiscountAmount: maxDiscountAmount?.toString(),
      usageLimit,
      perUserLimit: perUserLimit ?? 1,
      isFirstOrderOnly: isFirstOrderOnly ?? false,
      expiresAt: new Date(expiresAt),
    })
    .returning();

  await createAuditLog({
    entityType: "coupon",
    entityId: coupon.id,
    action: "CREATED",
    actorId: req.user!.userId,
    afterState: coupon,
  });

  res.status(201).json(coupon);
});

router.delete("/admin/promotions/coupons/:id", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  await db
    .update(couponsTable)
    .set({ isActive: false })
    .where(eq(couponsTable.id, id));

  await createAuditLog({
    entityType: "coupon",
    entityId: id,
    action: "DEACTIVATED",
    actorId: req.user!.userId,
  });

  res.json({ deactivated: true });
});

export default router;
