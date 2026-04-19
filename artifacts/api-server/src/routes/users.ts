import { Router, type IRouter } from "express";
import { db, usersTable, addressesTable, ordersTable, orderItemsTable, walletTransactionsTable, wishlistTable, productsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth";
import { createAuditLog } from "../lib/audit";

const router: IRouter = Router();

router.get("/users/me", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.user!.userId));

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.json({
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    walletBalance: user.walletBalance,
    createdAt: user.createdAt,
  });
});

router.put("/users/me", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { name, phone } = req.body;
  const userId = req.user!.userId;

  const [updated] = await db
    .update(usersTable)
    .set({ name, phone })
    .where(eq(usersTable.id, userId))
    .returning();

  res.json({ id: updated.id, name: updated.name, phone: updated.phone });
});

router.get("/users/me/addresses", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const addresses = await db
    .select()
    .from(addressesTable)
    .where(eq(addressesTable.userId, req.user!.userId));
  res.json(addresses);
});

router.post("/users/me/addresses", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { label, addressLine, city, state, pincode, lat, lng, isDefault } = req.body;

  if (!addressLine || !city || !state || !pincode) {
    res.status(400).json({ error: "addressLine, city, state, pincode are required" });
    return;
  }

  if (isDefault) {
    await db
      .update(addressesTable)
      .set({ isDefault: false })
      .where(eq(addressesTable.userId, req.user!.userId));
  }

  const [address] = await db
    .insert(addressesTable)
    .values({
      userId: req.user!.userId,
      label: label ?? "Home",
      addressLine,
      city,
      state,
      pincode,
      lat,
      lng,
      isDefault: isDefault ?? false,
    })
    .returning();

  res.status(201).json(address);
});

router.delete("/users/me/addresses/:id", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  await db
    .delete(addressesTable)
    .where(eq(addressesTable.id, id));

  res.sendStatus(204);
});

router.get("/users/me/orders", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const orders = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.userId, req.user!.userId))
    .orderBy(desc(ordersTable.createdAt))
    .limit(20);

  res.json(orders);
});

router.get("/users/me/wallet", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.user!.userId));

  const transactions = await db
    .select()
    .from(walletTransactionsTable)
    .where(eq(walletTransactionsTable.userId, req.user!.userId))
    .orderBy(desc(walletTransactionsTable.createdAt))
    .limit(20);

  res.json({ balance: user?.walletBalance, transactions });
});

router.get("/users/me/wishlist", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const items = await db
    .select({
      id: wishlistTable.id,
      productId: wishlistTable.productId,
      createdAt: wishlistTable.createdAt,
      productName: productsTable.name,
      productMrp: productsTable.mrp,
      productSellingPrice: productsTable.sellingPrice,
      productImageUrl: productsTable.imageUrl,
    })
    .from(wishlistTable)
    .leftJoin(productsTable, eq(wishlistTable.productId, productsTable.id))
    .where(eq(wishlistTable.userId, req.user!.userId));

  res.json(items);
});

router.post("/users/me/wishlist", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { productId } = req.body;
  if (!productId) {
    res.status(400).json({ error: "productId is required" });
    return;
  }

  const [item] = await db
    .insert(wishlistTable)
    .values({ userId: req.user!.userId, productId })
    .returning();

  res.status(201).json(item);
});

router.delete("/users/me/wishlist/:productId", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const productId = parseInt(Array.isArray(req.params.productId) ? req.params.productId[0] : req.params.productId, 10);

  await db
    .delete(wishlistTable)
    .where(eq(wishlistTable.productId, productId));

  res.sendStatus(204);
});

export default router;
