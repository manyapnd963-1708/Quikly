import { Router, type IRouter } from "express";
import {
  db,
  usersTable,
  productsTable,
  ordersTable,
  darkStoresTable,
  auditLogsTable,
  deliveryPartnersTable,
  categoriesTable,
  brandsTable,
} from "@workspace/db";
import { eq, desc, count, sql } from "drizzle-orm";
import { requireAdmin, type AuthRequest } from "../middlewares/auth";
import { restockInventory } from "../lib/inventoryService";
import { transitionOrderStatus } from "../lib/orderOrchestrator";
import { createAuditLog } from "../lib/audit";
import { deleteCache, deleteCachePattern } from "../lib/redis";

const router: IRouter = Router();

router.get("/admin/dashboard", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const [{ totalUsers }] = await db.select({ totalUsers: count() }).from(usersTable);
  const [{ totalOrders }] = await db.select({ totalOrders: count() }).from(ordersTable);
  const [{ totalProducts }] = await db.select({ totalProducts: count() }).from(productsTable);
  const [{ totalPartners }] = await db.select({ totalPartners: count() }).from(deliveryPartnersTable);

  const recentOrders = await db
    .select()
    .from(ordersTable)
    .orderBy(desc(ordersTable.createdAt))
    .limit(10);

  const ordersByStatus = await db
    .select({ status: ordersTable.status, count: count() })
    .from(ordersTable)
    .groupBy(ordersTable.status);

  res.json({
    stats: { totalUsers, totalOrders, totalProducts, totalPartners },
    recentOrders,
    ordersByStatus,
  });
});

router.get("/admin/users", requireAdmin, async (req, res): Promise<void> => {
  const { page = "1", limit = "20" } = req.query as Record<string, string>;
  const pageNum = parseInt(page, 10);
  const limitNum = parseInt(limit, 10);

  const users = await db
    .select()
    .from(usersTable)
    .orderBy(desc(usersTable.createdAt))
    .limit(limitNum)
    .offset((pageNum - 1) * limitNum);

  res.json(users);
});

router.put("/admin/users/:id/block", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
  const { block } = req.body;

  const [updated] = await db
    .update(usersTable)
    .set({ isBlocked: block !== false })
    .where(eq(usersTable.id, id))
    .returning();

  await createAuditLog({
    entityType: "user",
    entityId: id,
    action: block !== false ? "BLOCKED" : "UNBLOCKED",
    actorId: req.user!.userId,
  });

  res.json({ id: updated.id, isBlocked: updated.isBlocked });
});

router.get("/admin/products", requireAdmin, async (req, res): Promise<void> => {
  const products = await db
    .select()
    .from(productsTable)
    .orderBy(desc(productsTable.createdAt))
    .limit(50);

  res.json(products);
});

router.post("/admin/products", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const { sku, name, description, categoryId, brandId, mrp, sellingPrice, unit, imageUrl, tags } = req.body;

  if (!sku || !name || !categoryId || !mrp || !sellingPrice) {
    res.status(400).json({ error: "sku, name, categoryId, mrp, sellingPrice are required" });
    return;
  }

  const [product] = await db
    .insert(productsTable)
    .values({ sku, name, description, categoryId, brandId, mrp: mrp.toString(), sellingPrice: sellingPrice.toString(), unit: unit ?? "piece", imageUrl, tags })
    .returning();

  await deleteCachePattern("product:*");

  res.status(201).json(product);
});

router.put("/admin/products/:id", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  const { name, mrp, sellingPrice, isActive, description, imageUrl } = req.body;

  const [before] = await db.select().from(productsTable).where(eq(productsTable.id, id));
  if (!before) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const [updated] = await db
    .update(productsTable)
    .set({
      name: name ?? before.name,
      mrp: mrp !== undefined ? mrp.toString() : before.mrp,
      sellingPrice: sellingPrice !== undefined ? sellingPrice.toString() : before.sellingPrice,
      isActive: isActive !== undefined ? isActive : before.isActive,
      description: description ?? before.description,
      imageUrl: imageUrl ?? before.imageUrl,
    })
    .where(eq(productsTable.id, id))
    .returning();

  await deleteCache(`product:${id}`);

  await createAuditLog({
    entityType: "product",
    entityId: id,
    action: "UPDATED",
    actorId: req.user!.userId,
    beforeState: before,
    afterState: updated,
  });

  res.json(updated);
});

router.post("/admin/inventory/restock", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const { storeId, productId, quantity, reason } = req.body;

  if (!storeId || !productId || !quantity) {
    res.status(400).json({ error: "storeId, productId, quantity are required" });
    return;
  }

  await restockInventory(storeId, productId, quantity, reason ?? "admin_restock");

  await createAuditLog({
    entityType: "inventory",
    entityId: `${storeId}:${productId}`,
    action: "RESTOCKED",
    actorId: req.user!.userId,
    metadata: { quantity, reason },
  });

  res.json({ success: true, message: `Restocked ${quantity} units` });
});

router.get("/admin/orders", requireAdmin, async (req, res): Promise<void> => {
  const { page = "1", limit = "20", status } = req.query as Record<string, string>;
  const pageNum = parseInt(page, 10);
  const limitNum = parseInt(limit, 10);

  const query = db
    .select()
    .from(ordersTable)
    .orderBy(desc(ordersTable.createdAt))
    .limit(limitNum)
    .offset((pageNum - 1) * limitNum);

  const orders = await query;
  res.json({ orders, page: pageNum, limit: limitNum });
});

router.post("/admin/orders/:id/force-cancel", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
  const { reason } = req.body;

  const result = await transitionOrderStatus(id, "CANCELLED", reason ?? "Admin force cancel", `admin:${req.user!.userId}`);

  if (!result.success) {
    res.status(409).json({ error: result.error });
    return;
  }

  await createAuditLog({
    entityType: "order",
    entityId: id,
    action: "FORCE_CANCELLED",
    actorId: req.user!.userId,
    metadata: { reason },
  });

  res.json({ success: true });
});

router.get("/admin/audit-logs", requireAdmin, async (req, res): Promise<void> => {
  const { entityType, limit = "50" } = req.query as Record<string, string>;

  const logs = await db
    .select()
    .from(auditLogsTable)
    .orderBy(desc(auditLogsTable.createdAt))
    .limit(parseInt(limit, 10));

  res.json(logs);
});

router.get("/admin/stores", requireAdmin, async (req, res): Promise<void> => {
  const stores = await db.select().from(darkStoresTable);
  res.json(stores);
});

router.post("/admin/stores", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const { name, code, addressLine, city, pincode, lat, lng, servicePincodes, maxDeliveryRadiusKm } = req.body;

  if (!name || !code || !addressLine || !city || !pincode || !lat || !lng) {
    res.status(400).json({ error: "name, code, addressLine, city, pincode, lat, lng are required" });
    return;
  }

  const [store] = await db
    .insert(darkStoresTable)
    .values({
      name,
      code,
      addressLine,
      city,
      pincode,
      lat: lat.toString(),
      lng: lng.toString(),
      servicePincodes: servicePincodes ?? [],
      maxDeliveryRadiusKm: maxDeliveryRadiusKm?.toString() ?? "5.00",
    })
    .returning();

  res.status(201).json(store);
});

router.put("/admin/delivery-partners/:id/verify", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  const [updated] = await db
    .update(deliveryPartnersTable)
    .set({ isVerified: true })
    .where(eq(deliveryPartnersTable.id, id))
    .returning();

  res.json(updated);
});

router.post("/admin/categories", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const { name, slug, imageUrl, parentId, sortOrder } = req.body;

  if (!name || !slug) {
    res.status(400).json({ error: "name and slug are required" });
    return;
  }

  const [category] = await db
    .insert(categoriesTable)
    .values({ name, slug, imageUrl, parentId, sortOrder: sortOrder ?? 0 })
    .returning();

  await deleteCache("categories:all");

  res.status(201).json(category);
});

router.post("/admin/brands", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const { name, slug, logoUrl } = req.body;

  if (!name || !slug) {
    res.status(400).json({ error: "name and slug are required" });
    return;
  }

  const [brand] = await db
    .insert(brandsTable)
    .values({ name, slug, logoUrl })
    .returning();

  res.status(201).json(brand);
});

export default router;
