import {
  pgTable,
  serial,
  text,
  timestamp,
  boolean,
  numeric,
  integer,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { ordersTable } from "./orders";

export const deliveryPartnersTable = pgTable("delivery_partners", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => usersTable.id),
  name: text("name").notNull(),
  phone: text("phone").notNull().unique(),
  vehicleType: text("vehicle_type").notNull().default("bike"),
  vehicleNumber: text("vehicle_number"),
  status: text("status").notNull().default("offline"),
  currentLat: numeric("current_lat", { precision: 10, scale: 7 }),
  currentLng: numeric("current_lng", { precision: 10, scale: 7 }),
  currentPincode: text("current_pincode"),
  isVerified: boolean("is_verified").notNull().default(false),
  totalDeliveries: integer("total_deliveries").notNull().default(0),
  rating: numeric("rating", { precision: 3, scale: 2 }).default("5.00"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type DeliveryPartner = typeof deliveryPartnersTable.$inferSelect;

export const deliveryAssignmentsTable = pgTable("delivery_assignments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => ordersTable.id),
  partnerId: integer("partner_id")
    .notNull()
    .references(() => deliveryPartnersTable.id),
  status: text("status").notNull().default("ASSIGNED"),
  assignedAt: timestamp("assigned_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  pickedUpAt: timestamp("picked_up_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  rejectedAt: timestamp("rejected_at", { withTimezone: true }),
  rejectReason: text("reject_reason"),
  distanceKm: numeric("distance_km", { precision: 6, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type DeliveryAssignment = typeof deliveryAssignmentsTable.$inferSelect;

export const riderLocationLogsTable = pgTable("rider_location_logs", {
  id: serial("id").primaryKey(),
  partnerId: integer("partner_id")
    .notNull()
    .references(() => deliveryPartnersTable.id),
  orderId: integer("order_id").references(() => ordersTable.id),
  lat: numeric("lat", { precision: 10, scale: 7 }).notNull(),
  lng: numeric("lng", { precision: 10, scale: 7 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type RiderLocationLog = typeof riderLocationLogsTable.$inferSelect;
