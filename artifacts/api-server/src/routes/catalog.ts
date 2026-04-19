import { Router, type IRouter } from "express";
import {
  db,
  productsTable,
  categoriesTable,
  brandsTable,
  inventoryTable,
  darkStoresTable,
} from "@workspace/db";
import { eq, and, ilike, sql, inArray } from "drizzle-orm";
import { getCache, setCache } from "../lib/redis";

const router: IRouter = Router();

router.get("/catalog/categories", async (req, res): Promise<void> => {
  const cacheKey = "categories:all";
  const cached = await getCache(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  const categories = await db
    .select()
    .from(categoriesTable)
    .where(eq(categoriesTable.isActive, true))
    .orderBy(categoriesTable.sortOrder);

  await setCache(cacheKey, categories, 600);
  res.json(categories);
});

router.get("/catalog/brands", async (req, res): Promise<void> => {
  const brands = await db
    .select()
    .from(brandsTable)
    .where(eq(brandsTable.isActive, true));
  res.json(brands);
});

router.get("/catalog/products", async (req, res): Promise<void> => {
  const {
    categoryId,
    brandId,
    search,
    storeId,
    page = "1",
    limit = "20",
    minPrice,
    maxPrice,
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(50, parseInt(limit, 10));
  const offset = (pageNum - 1) * limitNum;

  const conditions = [eq(productsTable.isActive, true)];

  if (categoryId) conditions.push(eq(productsTable.categoryId, parseInt(categoryId, 10)));
  if (brandId) conditions.push(eq(productsTable.brandId, parseInt(brandId, 10)));
  if (search) conditions.push(ilike(productsTable.name, `%${search}%`));

  const products = await db
    .select({
      id: productsTable.id,
      sku: productsTable.sku,
      name: productsTable.name,
      description: productsTable.description,
      categoryId: productsTable.categoryId,
      brandId: productsTable.brandId,
      mrp: productsTable.mrp,
      sellingPrice: productsTable.sellingPrice,
      unit: productsTable.unit,
      weight: productsTable.weight,
      imageUrl: productsTable.imageUrl,
      tags: productsTable.tags,
      substituteProductId: productsTable.substituteProductId,
    })
    .from(productsTable)
    .where(and(...conditions))
    .orderBy(productsTable.name)
    .limit(limitNum)
    .offset(offset);

  if (storeId) {
    const productIds = products.map((p) => p.id);
    if (productIds.length > 0) {
      const inventory = await db
        .select()
        .from(inventoryTable)
        .where(
          and(
            eq(inventoryTable.storeId, parseInt(storeId, 10)),
            inArray(inventoryTable.productId, productIds),
          ),
        );

      const invMap = new Map(inventory.map((i) => [i.productId, i]));

      const enriched = products.map((p) => {
        const inv = invMap.get(p.id);
        return {
          ...p,
          availableQty: inv ? inv.quantity - inv.reservedQuantity : 0,
          inStock: inv ? inv.quantity - inv.reservedQuantity > 0 : false,
        };
      });

      res.json({ products: enriched, page: pageNum, limit: limitNum });
      return;
    }
  }

  res.json({ products, page: pageNum, limit: limitNum });
});

router.get("/catalog/products/:id", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(rawId, 10);

  const cacheKey = `product:${id}`;
  const cached = await getCache(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, id));

  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  await setCache(cacheKey, product, 300);
  res.json(product);
});

router.get("/catalog/serviceability", async (req, res): Promise<void> => {
  const { pincode } = req.query as { pincode: string };

  if (!pincode) {
    res.status(400).json({ error: "pincode is required" });
    return;
  }

  const stores = await db
    .select()
    .from(darkStoresTable)
    .where(eq(darkStoresTable.isActive, true));

  const serviceable = stores.filter(
    (s) =>
      (s.servicePincodes ?? []).length === 0 ||
      (s.servicePincodes ?? []).includes(pincode),
  );

  res.json({
    pincode,
    isServiceable: serviceable.length > 0,
    stores: serviceable.map((s) => ({
      id: s.id,
      name: s.name,
      city: s.city,
      estimatedDeliveryMinutes: 10,
    })),
  });
});

export default router;
