# ZeptoClone — Quick Commerce Backend

## Overview

Production-grade Zepto/Blinkit instant grocery delivery system clone. Focuses on backend architecture, scalability, concurrency, and system design patterns.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Cache**: Redis (ioredis) — inventory, catalog, distributed locks
- **Auth**: JWT (jsonwebtoken + bcryptjs)
- **Real-time**: WebSockets (ws) at `/api/ws`
- **Scheduler**: node-cron (4 background jobs)
- **Validation**: Zod (zod/v4), drizzle-zod
- **Logging**: pino + pino-http (structured JSON)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm --filter @workspace/api-server run dev` — run API server
- `pnpm --filter @workspace/api-server run seed` — seed database with test data
- `pnpm --filter @workspace/db run push` — push schema changes to DB
- `pnpm run typecheck` — full typecheck

## Test Credentials (after seeding)

| Role     | Email                   | Password   |
|----------|-------------------------|------------|
| Admin    | admin@zepto.com         | Admin@123  |
| Customer | rahul@example.com       | User@123   |
| Rider    | arjun.rider@zepto.com   | Rider@123  |

## Functional Modules

1. **User Management** — JWT auth, profiles, addresses, wallet, wishlist, order history
2. **Product Catalog** — categories, brands, products, search, pagination, Redis cache
3. **Dark Store Inventory** — 3 stores, per-store stock, Redis-cached, concurrency-safe
4. **Store Allocator** — Haversine distance + stock check → nearest store
5. **Cart System** — add/remove/update, coupon validation, expiry, pricing
6. **Order Lifecycle** — 9-state machine (CREATED → DELIVERED), full audit
7. **ACID Checkout** — reserve → pay → confirm or rollback inventory
8. **Mock Payment** — UPI/Card/Wallet/COD with realistic failure rates + refunds
9. **Delivery Module** — rider registration, GPS assignment, status, tracking
10. **WebSocket Tracking** — real-time order status + rider location push
11. **Coupon Engine** — PERCENTAGE/FLAT, first-order, per-user limits, expiry
12. **Admin Dashboard** — products, inventory, orders, users, stores, audit logs
13. **Schedulers** — coupon expiry, payment timeout, cart cleanup, low stock alerts

## Database Schema Files

- `lib/db/src/schema/users.ts` — users, addresses, wallet_transactions
- `lib/db/src/schema/catalog.ts` — categories, brands, products
- `lib/db/src/schema/darkstores.ts` — dark_stores, inventory, inventory_logs
- `lib/db/src/schema/orders.ts` — carts, cart_items, orders, order_items, history
- `lib/db/src/schema/delivery.ts` — delivery_partners, assignments, location_logs
- `lib/db/src/schema/payments.ts` — payments
- `lib/db/src/schema/promotions.ts` — coupons, coupon_usages
- `lib/db/src/schema/audit.ts` — audit_logs, wishlist

## Architecture Notes

### Inventory Concurrency (Overselling Prevention)
```sql
UPDATE inventory
SET reserved_quantity = reserved_quantity + qty
WHERE store_id = ? AND product_id = ?
  AND (quantity - reserved_quantity) >= qty  -- row-level lock prevents race conditions
```

### Order State Machine
`CREATED → PAYMENT_PENDING → CONFIRMED → PICKING → PACKED → RIDER_ASSIGNED → OUT_FOR_DELIVERY → DELIVERED`
All transitions validated and audited. CANCELLED allowed from any pre-delivery state.

### Redis Cache Strategy
- `inv:{storeId}:{productId}` — 60s TTL (invalidated on change)
- `product:{id}` — 300s TTL
- `categories:all` — 600s TTL
- `lock:{key}` — distributed lock via NX SET
- Gracefully degrades if Redis unavailable (runs in DB-only mode)

### Design Patterns
- **Strategy**: Coupon engine (PERCENTAGE vs FLAT discount)
- **State Machine**: Order lifecycle with allowed transition map
- **Observer**: WebSocket broadcast on state changes
- **Factory**: Payment method routing
- **Singleton**: DB pool, Redis, Logger
- **Repository**: Drizzle ORM table abstractions
