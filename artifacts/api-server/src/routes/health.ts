import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const router: IRouter = Router();

router.get("/healthz", async (_req, res): Promise<void> => {
  try {
    await db.execute(sql`SELECT 1`);
    res.json({
      status: "ok",
      service: "ZeptoClone API",
      version: "1.0.0",
      timestamp: new Date().toISOString(),
      db: "connected",
    });
  } catch {
    res.status(503).json({ status: "error", db: "disconnected" });
  }
});

router.get("/api-info", (_req, res): void => {
  res.json({
    name: "ZeptoClone - Quick Commerce Backend",
    version: "1.0.0",
    description: "Production-grade Zepto/Blinkit instant grocery delivery system clone",
    modules: [
      "User Management (JWT auth, wallet, addresses, wishlist)",
      "Product Catalog (categories, brands, variants, search, pagination)",
      "Dark Store Inventory (Redis-cached, reservation, concurrency-safe)",
      "Nearest Store Allocator (distance + stock-based selection)",
      "Cart System (real-time pricing, coupon validation, expiry)",
      "Order Orchestration (state machine: CREATED → DELIVERED)",
      "ACID Checkout (reserve → pay → confirm or rollback)",
      "Mock Payment Gateway (UPI, Card, Wallet, COD + refunds)",
      "Delivery Partner Module (assignment, tracking, rejection)",
      "Real-time WebSocket (order updates, rider location)",
      "Promotion Engine (%, flat, first-order, conditional coupons)",
      "Admin Dashboard (products, inventory, orders, users, audit)",
      "Background Schedulers (coupon expiry, payment timeout, cart cleanup)",
    ],
    designPatterns: [
      "Strategy Pattern: Coupon discount calculation",
      "State Machine: Order lifecycle",
      "Repository Pattern: Drizzle ORM",
      "Observer Pattern: WebSocket broadcasts",
      "Singleton: DB, Redis, Logger",
    ],
    systemDesign: {
      inventoryConcurrency: "SQL row-level locking (quantity - reserved >= requested)",
      cache: "Redis for inventory, catalog, stores (TTL-based eviction)",
      deliveryETA: "Haversine distance + picking/packing time estimation",
      storeSelection: "Nearest store with full stock, fallback to partial",
      paymentRollback: "Inventory auto-released on payment failure",
    },
  });
});

export default router;
