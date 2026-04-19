import {
  pgTable,
  serial,
  text,
  timestamp,
  numeric,
  integer,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { ordersTable } from "./orders";

export const paymentsTable = pgTable("payments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => ordersTable.id),
  userId: integer("user_id")
    .notNull()
    .references(() => usersTable.id),
  method: text("method").notNull(),
  status: text("status").notNull().default("PENDING"),
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  gatewayTransactionId: text("gateway_transaction_id"),
  gatewayResponse: text("gateway_response"),
  failureReason: text("failure_reason"),
  refundAmount: numeric("refund_amount", { precision: 10, scale: 2 }).default(
    "0.00",
  ),
  refundStatus: text("refund_status"),
  refundedAt: timestamp("refunded_at", { withTimezone: true }),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type Payment = typeof paymentsTable.$inferSelect;
