# ZeptoClone — Production-Grade Quick Commerce Backend

A production-style **Zepto/Blinkit instant grocery delivery system** clone built with **Node.js + Express + PostgreSQL + Redis + WebSockets**, focused on backend architecture, scalability, concurrency, and system design.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        Client (Mobile / Web)                      │
└─────────────────────┬───────────────────────────────────────────┘
                       │ HTTP / WebSocket
┌─────────────────────▼───────────────────────────────────────────┐
│                  Reverse Proxy (path-based routing)               │
└─────────────────────┬───────────────────────────────────────────┘
                       │
┌─────────────────────▼───────────────────────────────────────────┐
│              ZeptoClone API Server (Express 5 + Node 24)          │
│                                                                    │
│   Auth   │  Catalog  │  Cart  │  Checkout  │  Orders  │  Admin   │
│  Router  │  Router   │ Router │   Router   │  Router  │  Router  │
│                                                                    │
│   InventoryService  │  StoreAllocator  │  OrderOrchestrator       │
│   CouponEngine      │  DeliveryAssigner │  MockPaymentGateway     │
│   GeoService (Haversine) │ AuditService │ WebSocket Server         │
│   Schedulers (node-cron)                                           │
└──────────┬──────────────────────────────────┬───────────────────┘
           │                                  │
┌──────────▼──────────┐          ┌────────────▼────────────────────┐
│     PostgreSQL DB    │          │          Redis Cache             │
│                      │          │                                  │
│  Users               │          │  inv:{storeId}:{productId}      │
│  Addresses           │          │  product:{id}                    │
│  Products            │          │  categories:all                  │
│  Categories          │          │  stores:all                      │
│  Dark Stores         │          │  lock:{key}  (distributed lock)  │
│  Inventory           │          │                                  │
│  Orders              │          └──────────────────────────────────┘
│  OrderItems          │
│  Payments            │
│  Coupons             │
│  DeliveryPartners    │
│  Assignments         │
│  AuditLogs           │
└──────────────────────┘
```

---

## Functional Modules

### 1. User Management
- JWT-based registration and login
- Role-based access (customer, rider, admin)
- Saved addresses with default selection
- Wallet balance + transaction history
- Wishlist management
- Order history

### 2. Product Catalog System
- Categories (hierarchical) and brands
- Product variants (e.g., Amul Milk 500ml / 1L)
- SKU management, MRP vs. selling price
- Search, filter by category/brand, pagination
- Substitute product logic (e.g., Amul Milk → Mother Dairy)
- Product availability by dark store
- Redis-cached catalog (600s TTL)

### 3. Dark Store Inventory System (Core)
Three dark stores (South Delhi, Noida, Gurgaon), each with separate stock:

```
Product X:  Store A → 8 units  |  Store B → 0 units  |  Store C → 23 units
```

- **Inventory Reservation**: Stock locked at checkout start, released on payment failure
- **Concurrency Control**: SQL `WHERE quantity - reserved_quantity >= requested` prevents overselling
- **Redis Cache**: Real-time stock read from cache (60s TTL), DB as source of truth
- **Inventory Logs**: Full audit trail of every stock change
- **Low Stock Alerts**: Hourly cron alerts when stock ≤ threshold

### 4. Nearest Store Allocation Engine
1. Filter stores by delivery radius (Haversine distance)
2. Filter by pincode serviceability
3. Check inventory for all cart items
4. Select nearest store with complete stock
5. Fallback to nearest store with partial stock

### 5. Cart System
- Add/remove/update items with real-time pricing
- Coupon validation before applying
- Delivery fee waived above ₹199 threshold
- Surge fee support for peak demand
- Cart expiry (30 minutes) with auto-cleanup scheduler

### 6. Order Lifecycle State Machine

```
CREATED → PAYMENT_PENDING → CONFIRMED → PICKING → PACKED → RIDER_ASSIGNED → OUT_FOR_DELIVERY → DELIVERED
    ↘           ↘               ↘           ↘        ↘           ↘                ↘
                                        CANCELLED (from any pre-delivery state)
```

Every transition is validated, logged, and audited.

### 7. ACID-Compliant Checkout Flow

```
1. Validate cart items exist
2. Find best dark store (geo + stock)
3. Validate coupon (if any)
4. Reserve inventory (SQL-locked)
5. Create order record
6. Process payment (mock gateway)
   ├── SUCCESS → Confirm order, deduct inventory, assign rider, estimate ETA
   └── FAILURE → Cancel order, release inventory (full rollback)
7. Trigger async delivery assignment pipeline
```

### 8. Delivery Partner Module
- Rider registration with vehicle details
- Status management: `available` | `busy` | `offline`
- GPS-based nearest rider assignment (Haversine)
- Order pickup and delivery confirmation
- Rejection workflow (auto re-attempts)
- Rider stats (total deliveries, rating)

### 9. Real-Time Delivery Tracking
- WebSocket server at `ws://<host>/api/ws?token=<jwt>`
- Subscribe to order channel: `{ type: "SUBSCRIBE_ORDER", orderId: 123 }`
- Rider location broadcasts: `{ type: "RIDER_LOCATION", lat, lng, orderId }`
- Order status push events on every state transition

### 10. Payment System (Mock Gateway)
| Method | Success Rate | Notes |
|--------|-------------|-------|
| COD    | 100%        | Always succeeds |
| WALLET | 99%         | Near-instant |
| UPI    | 92%         | Simulates network failures |
| CARD   | 88%         | Simulates bank declines |

- Automatic refund processing on cancellation
- Partial refund support
- Gateway response logging

### 11. Promotion / Coupon Engine (Strategy Pattern)
| Type | Example | Logic |
|------|---------|-------|
| PERCENTAGE | 10% OFF | `(total * rate / 100)`, capped by maxDiscountAmount |
| FLAT | ₹50 OFF | `min(flatValue, total)` |

- First-order-only coupons
- Per-user usage limits
- Global usage limits
- Minimum order amount validation
- Expiry-based cleanup via cron scheduler

### 12. Admin System
- Dashboard with live stats (users, orders, products, partners)
- Product CRUD + price updates
- Inventory restocking per store
- Force-cancel any order
- Block/unblock users
- Create/deactivate coupons
- Verify delivery partners
- Audit log viewer

---

## Non-Functional Architecture

### Caching Strategy (Redis)
| Cache Key | TTL | Eviction |
|-----------|-----|---------|
| `inv:{storeId}:{productId}` | 60s | On any inventory change |
| `product:{id}` | 300s | On product update |
| `categories:all` | 600s | On category add/update |
| `stores:all` | 300s | On store update |
| `lock:{key}` | 30s | Distributed lock (NX) |

### Concurrency Handling
The critical overselling prevention is in `reserveInventory()`:

```sql
UPDATE inventory 
SET reserved_quantity = reserved_quantity + :qty
WHERE store_id = :storeId 
  AND product_id = :productId
  AND (quantity - reserved_quantity) >= :qty  -- ← Row-level check prevents overselling
```

If two users simultaneously attempt to buy the last item, only one succeeds. The other gets `0 rows updated`, and the reservation fails safely.

### Background Schedulers (node-cron)
| Job | Interval | Purpose |
|-----|----------|---------|
| Coupon Expiry | Every 10 min | Deactivate expired coupons |
| Payment Timeout | Every 5 min | Cancel PAYMENT_PENDING orders >5min |
| Cart Cleanup | Every 15 min | Delete abandoned carts |
| Low Stock Alert | Every 1 hour | Log items below threshold |

### Logging & Auditing
- **pino** + **pino-http** for structured JSON logging
- `req.log` in route handlers (auto request correlation)
- `audit_logs` table: every admin action, order change, and inventory event
- Sensitive headers auto-redacted (Authorization, Cookie)

---

## Design Patterns

| Pattern | Implementation |
|---------|---------------|
| **Strategy** | Coupon discount: `PERCENTAGE` vs `FLAT` in `couponEngine.ts` |
| **State Machine** | Order lifecycle in `orderOrchestrator.ts` with allowed transition map |
| **Repository** | Drizzle ORM table abstractions per domain |
| **Observer** | WebSocket `broadcastOrderUpdate()` on every state change |
| **Factory** | `processPayment(method)` routes to UPI/Card/Wallet/COD handler |
| **Singleton** | DB pool, Redis client, pino logger |

---

## Database Schema

```
users                    → addresses, wallet_transactions, wishlist
categories (tree)        → products
brands                   → products
products                 → cart_items, order_items, inventory
dark_stores              → inventory, orders, delivery_assignments
carts                    → cart_items
orders                   → order_items, order_status_history, payments
delivery_partners        → delivery_assignments, rider_location_logs
coupons                  → coupon_usages
audit_logs               (entity + action + before/after JSON)
```

All tables have:
- Primary keys (serial)
- Foreign key constraints
- Timestamps (created_at, updated_at with timezone)
- Indexed lookup columns

---

## Quick Start

### 1. Run the server
```bash
pnpm --filter @workspace/api-server run dev
```

### 2. Seed the database
```bash
pnpm --filter @workspace/api-server run seed
```

### 3. Test credentials
| Role     | Email                   | Password   |
|----------|-------------------------|------------|
| Admin    | admin@zepto.com         | Admin@123  |
| Customer | rahul@example.com       | User@123   |
| Rider    | arjun.rider@zepto.com   | Rider@123  |

---

## API Reference

### Authentication
```http
POST /api/auth/register   { name, email, phone, password }
POST /api/auth/login      { email, password } → { token, user }
```

### Customer Flow
```http
# Profile
GET  /api/users/me
PUT  /api/users/me

# Addresses
GET  /api/users/me/addresses
POST /api/users/me/addresses  { label, addressLine, city, state, pincode, lat, lng }

# Check serviceability
GET  /api/catalog/serviceability?pincode=110016

# Browse products
GET  /api/catalog/categories
GET  /api/catalog/products?search=milk&categoryId=1&storeId=1&page=1&limit=20
GET  /api/catalog/products/:id

# Cart
GET    /api/cart
POST   /api/cart/items          { productId, quantity }
PUT    /api/cart/items/:id      { quantity }
DELETE /api/cart/items/:id

# Checkout (ACID transactional)
POST /api/checkout/initiate {
  paymentMethod: "UPI"|"CARD"|"WALLET"|"COD",
  addressId: 1,
  couponCode: "FLAT50",   # optional
  userLat: 28.54, userLng: 77.20, userPincode: "110016"
}

# Orders
GET  /api/orders/:id
GET  /api/orders/:id/track
POST /api/orders/:id/cancel { reason }

# History & wallet
GET /api/users/me/orders
GET /api/users/me/wallet
```

### Rider Flow
```http
POST /api/delivery/partners/register  { name, phone, vehicleType }
PUT  /api/delivery/partners/status    { status: "available"|"busy"|"offline", lat, lng }
PUT  /api/delivery/partners/location  { lat, lng, orderId }
GET  /api/delivery/partners/assignments

POST /api/delivery/assignments/:id/pickup
POST /api/delivery/assignments/:id/deliver
POST /api/delivery/assignments/:id/reject  { reason }
```

### Admin Flow
```http
GET  /api/admin/dashboard
GET  /api/admin/users
PUT  /api/admin/users/:id/block { block: true|false }

POST /api/admin/products           { sku, name, categoryId, mrp, sellingPrice }
PUT  /api/admin/products/:id       { name, mrp, sellingPrice, isActive }

POST /api/admin/inventory/restock  { storeId, productId, quantity, reason }

GET  /api/admin/orders
POST /api/admin/orders/:id/force-cancel { reason }

POST /api/admin/promotions/coupons {
  code, discountType: "PERCENTAGE"|"FLAT", discountValue,
  minOrderAmount, expiresAt, usageLimit, isFirstOrderOnly
}
DELETE /api/admin/promotions/coupons/:id

GET /api/admin/audit-logs
POST /api/admin/stores  { name, code, addressLine, city, pincode, lat, lng }
PUT  /api/admin/delivery-partners/:id/verify
```

### WebSocket
```
ws://<host>/api/ws?token=<jwt>

# Subscribe to order updates
send: { "type": "SUBSCRIBE_ORDER", "orderId": 123 }
recv: { "type": "ORDER_UPDATE", "orderId": 123, "data": {...} }

# Rider sends location
send: { "type": "RIDER_LOCATION", "lat": 28.54, "lng": 77.20, "orderId": 123 }
```

---

## How This Resembles Real Blinkit/Zepto

| Feature | This Clone | Real World |
|---------|-----------|------------|
| Dark stores | 3 stores (Delhi, Noida, Gurgaon) | 600+ micro-warehouses |
| Inventory reservation | SQL row-level lock + Redis cache | Similar Redis/DB hybrid |
| Store selection | Haversine + stock check | More ML, same core |
| ETA calculation | Picking + packing + travel | Same formula, live traffic data |
| Order state machine | 9 states with allowed transitions | Same |
| Rider assignment | Nearest available with GPS | Same + ML ranking |
| Payment rollback | Inventory auto-released | Same |
| Concurrency | SQL conditional UPDATE | Redis atomic ops too |
| Scheduler | node-cron | Kafka Streams / Flink |
| Real-time | WebSocket | WebSocket + Kafka |

The key difference is **scale** — they run this on thousands of nodes with Kafka for event streaming and Kubernetes for orchestration. The core patterns are identical.

---

## Project Structure

```
artifacts/api-server/src/
├── index.ts                  # Server entrypoint (HTTP + WebSocket + Schedulers)
├── app.ts                    # Express app setup
├── seed.ts                   # Database seeder
├── lib/
│   ├── logger.ts             # pino structured logger (singleton)
│   ├── redis.ts              # Redis client + inventory cache helpers
│   ├── jwt.ts                # JWT sign/verify
│   ├── audit.ts              # Audit log writer
│   ├── geo.ts                # Haversine distance + ETA calculation
│   ├── pricing.ts            # Cart pricing (delivery, platform, surge fees)
│   ├── mockPayment.ts        # Mock payment gateway (UPI/Card/Wallet/COD)
│   ├── inventoryService.ts   # Reserve/release/deduct inventory
│   ├── storeAllocator.ts     # Nearest store selection algorithm
│   ├── orderOrchestrator.ts  # Order state machine
│   ├── deliveryAssigner.ts   # Nearest rider assignment
│   ├── couponEngine.ts       # Strategy pattern: discount calculation
│   ├── schedulers.ts         # node-cron background jobs
│   └── websocket.ts          # WebSocket server (real-time tracking)
├── middlewares/
│   └── auth.ts               # JWT auth middleware (requireAuth, requireAdmin, requireRider)
└── routes/
    ├── health.ts             # Health check + API info
    ├── auth.ts               # Register, login
    ├── users.ts              # Profile, addresses, wallet, wishlist
    ├── catalog.ts            # Products, categories, brands, serviceability
    ├── stores.ts             # Dark store info + inventory
    ├── cart.ts               # Cart management + coupon validation
    ├── checkout.ts           # ACID checkout + payment retry
    ├── orders.ts             # Order detail, cancel, track
    ├── delivery.ts           # Rider registration, status, assignments
    ├── promotions.ts         # Public coupon APIs
    └── admin.ts              # Full admin control panel

lib/db/src/schema/
├── users.ts                  # users, addresses, wallet_transactions
├── catalog.ts                # categories, brands, products
├── darkstores.ts             # dark_stores, inventory, inventory_logs
├── orders.ts                 # carts, cart_items, orders, order_items, history
├── delivery.ts               # delivery_partners, assignments, location_logs
├── payments.ts               # payments
├── promotions.ts             # coupons, coupon_usages
└── audit.ts                  # audit_logs, wishlist
```
