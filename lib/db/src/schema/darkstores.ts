import {
  pgTable,
  serial,
  text,
  timestamp,
  boolean,
  numeric,
  integer,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { productsTable } from "./catalog";

export const darkStoresTable = pgTable("dark_stores", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  code: text("code").notNull().unique(),
  addressLine: text("address_line").notNull(),
  city: text("city").notNull(),
  pincode: text("pincode").notNull(),
  lat: numeric("lat", { precision: 10, scale: 7 }).notNull(),
  lng: numeric("lng", { precision: 10, scale: 7 }).notNull(),
  servicePincodes: text("service_pincodes").array().notNull().default([]),
  isActive: boolean("is_active").notNull().default(true),
  maxDeliveryRadiusKm: numeric("max_delivery_radius_km", {
    precision: 5,
    scale: 2,
  })
    .notNull()
    .default("5.00"),
  avgPickingTimeMins: integer("avg_picking_time_mins").notNull().default(3),
  avgPackingTimeMins: integer("avg_packing_time_mins").notNull().default(2),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertDarkStoreSchema = createInsertSchema(darkStoresTable).omit({
  id: true,
  createdAt: true,
});
export type InsertDarkStore = z.infer<typeof insertDarkStoreSchema>;
export type DarkStore = typeof darkStoresTable.$inferSelect;

export const inventoryTable = pgTable("inventory", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id")
    .notNull()
    .references(() => darkStoresTable.id),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id),
  quantity: integer("quantity").notNull().default(0),
  reservedQuantity: integer("reserved_quantity").notNull().default(0),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type Inventory = typeof inventoryTable.$inferSelect;

export const inventoryLogsTable = pgTable("inventory_logs", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  productId: integer("product_id").notNull(),
  changeType: text("change_type").notNull(),
  quantityBefore: integer("quantity_before").notNull(),
  quantityAfter: integer("quantity_after").notNull(),
  reason: text("reason"),
  referenceId: text("reference_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type InventoryLog = typeof inventoryLogsTable.$inferSelect;
