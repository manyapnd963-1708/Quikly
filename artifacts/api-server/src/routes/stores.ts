import { Router, type IRouter } from "express";
import { db, darkStoresTable, inventoryTable, productsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { getCache, setCache } from "../lib/redis";

const router: IRouter = Router();

router.get("/stores", async (req, res): Promise<void> => {
  const cached = await getCache("stores:all");
  if (cached) {
    res.json(cached);
    return;
  }

  const stores = await db
    .select()
    .from(darkStoresTable)
    .where(eq(darkStoresTable.isActive, true));

  await setCache("stores:all", stores, 300);
  res.json(stores);
});

router.get("/stores/:id", async (req, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  const [store] = await db
    .select()
    .from(darkStoresTable)
    .where(eq(darkStoresTable.id, id));

  if (!store) {
    res.status(404).json({ error: "Store not found" });
    return;
  }

  res.json(store);
});

router.get("/stores/:id/inventory", async (req, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  const inventory = await db
    .select({
      productId: inventoryTable.productId,
      quantity: inventoryTable.quantity,
      reservedQuantity: inventoryTable.reservedQuantity,
      availableQty: productsTable.id,
      productName: productsTable.name,
      productSku: productsTable.sku,
      sellingPrice: productsTable.sellingPrice,
    })
    .from(inventoryTable)
    .leftJoin(productsTable, eq(inventoryTable.productId, productsTable.id))
    .where(eq(inventoryTable.storeId, id));

  const enriched = inventory.map((i) => ({
    productId: i.productId,
    productName: i.productName,
    productSku: i.productSku,
    sellingPrice: i.sellingPrice,
    quantity: i.quantity,
    reservedQuantity: i.reservedQuantity,
    availableQty: i.quantity - i.reservedQuantity,
    inStock: i.quantity - i.reservedQuantity > 0,
  }));

  res.json(enriched);
});

export default router;
