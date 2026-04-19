import { Router, type IRouter } from "express";
import {
  db,
  cartsTable,
  cartItemsTable,
  productsTable,
  inventoryTable,
} from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth";
import { validateCoupon } from "../lib/couponEngine";
import { calculatePricing } from "../lib/pricing";

const router: IRouter = Router();

async function getOrCreateCart(userId: number, storeId?: number) {
  const existing = await db
    .select()
    .from(cartsTable)
    .where(eq(cartsTable.userId, userId));

  if (existing.length > 0) return existing[0];

  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const [cart] = await db
    .insert(cartsTable)
    .values({ userId, storeId, expiresAt })
    .returning();

  return cart;
}

async function getCartWithItems(cartId: number) {
  const items = await db
    .select({
      id: cartItemsTable.id,
      cartId: cartItemsTable.cartId,
      productId: cartItemsTable.productId,
      quantity: cartItemsTable.quantity,
      priceAtAdd: cartItemsTable.priceAtAdd,
      productName: productsTable.name,
      productSku: productsTable.sku,
      productImageUrl: productsTable.imageUrl,
      productMrp: productsTable.mrp,
      productSellingPrice: productsTable.sellingPrice,
    })
    .from(cartItemsTable)
    .leftJoin(productsTable, eq(cartItemsTable.productId, productsTable.id))
    .where(eq(cartItemsTable.cartId, cartId));

  return items;
}

router.get("/cart", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const cart = await getOrCreateCart(req.user!.userId);
  const items = await getCartWithItems(cart.id);

  const subTotal = items.reduce(
    (sum, i) => sum + parseFloat(i.priceAtAdd as string) * i.quantity,
    0,
  );

  const pricing = calculatePricing(subTotal);

  res.json({ cart, items, pricing });
});

router.post("/cart/items", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { productId, quantity = 1, storeId } = req.body;

  if (!productId) {
    res.status(400).json({ error: "productId is required" });
    return;
  }

  const [product] = await db
    .select()
    .from(productsTable)
    .where(and(eq(productsTable.id, productId), eq(productsTable.isActive, true)));

  if (!product) {
    res.status(404).json({ error: "Product not found or unavailable" });
    return;
  }

  if (storeId) {
    const [inv] = await db
      .select()
      .from(inventoryTable)
      .where(
        and(
          eq(inventoryTable.storeId, storeId),
          eq(inventoryTable.productId, productId),
        ),
      );

    const available = inv ? inv.quantity - inv.reservedQuantity : 0;
    if (available < quantity) {
      res.status(409).json({
        error: "Insufficient stock",
        available,
        substituteProductId: product.substituteProductId,
      });
      return;
    }
  }

  const cart = await getOrCreateCart(req.user!.userId, storeId);

  const existing = await db
    .select()
    .from(cartItemsTable)
    .where(
      and(
        eq(cartItemsTable.cartId, cart.id),
        eq(cartItemsTable.productId, productId),
      ),
    );

  if (existing.length > 0) {
    const [updated] = await db
      .update(cartItemsTable)
      .set({ quantity: sql`${cartItemsTable.quantity} + ${quantity}` })
      .where(eq(cartItemsTable.id, existing[0].id))
      .returning();
    res.json(updated);
  } else {
    const [item] = await db
      .insert(cartItemsTable)
      .values({
        cartId: cart.id,
        productId,
        quantity,
        priceAtAdd: product.sellingPrice,
      })
      .returning();
    res.status(201).json(item);
  }
});

router.put("/cart/items/:productId", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const productId = parseInt(
    Array.isArray(req.params.productId) ? req.params.productId[0] : req.params.productId,
    10,
  );
  const { quantity } = req.body;

  const cart = await getOrCreateCart(req.user!.userId);

  if (quantity <= 0) {
    await db
      .delete(cartItemsTable)
      .where(
        and(
          eq(cartItemsTable.cartId, cart.id),
          eq(cartItemsTable.productId, productId),
        ),
      );
    res.json({ removed: true });
    return;
  }

  const [updated] = await db
    .update(cartItemsTable)
    .set({ quantity })
    .where(
      and(
        eq(cartItemsTable.cartId, cart.id),
        eq(cartItemsTable.productId, productId),
      ),
    )
    .returning();

  res.json(updated);
});

router.delete("/cart/items/:productId", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const productId = parseInt(
    Array.isArray(req.params.productId) ? req.params.productId[0] : req.params.productId,
    10,
  );

  const cart = await getOrCreateCart(req.user!.userId);

  await db
    .delete(cartItemsTable)
    .where(
      and(
        eq(cartItemsTable.cartId, cart.id),
        eq(cartItemsTable.productId, productId),
      ),
    );

  res.sendStatus(204);
});

router.delete("/cart", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const cart = await getOrCreateCart(req.user!.userId);

  await db.delete(cartItemsTable).where(eq(cartItemsTable.cartId, cart.id));

  res.json({ cleared: true });
});

router.post("/cart/coupon/validate", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { couponCode, cartTotal } = req.body;

  if (!couponCode || !cartTotal) {
    res.status(400).json({ error: "couponCode and cartTotal are required" });
    return;
  }

  const result = await validateCoupon(couponCode, req.user!.userId, cartTotal);
  res.json(result);
});

export default router;
