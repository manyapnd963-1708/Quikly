import {
  db,
  deliveryPartnersTable,
  deliveryAssignmentsTable,
} from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { haversineKm } from "./geo";
import { transitionOrderStatus } from "./orderOrchestrator";
import { logger } from "./logger";

export async function assignNearestRider(
  orderId: number,
  storeLat: number,
  storeLng: number,
  pincode: string,
): Promise<{ success: boolean; partnerId?: number; error?: string }> {
  const availableRiders = await db
    .select()
    .from(deliveryPartnersTable)
    .where(
      and(
        eq(deliveryPartnersTable.status, "available"),
        eq(deliveryPartnersTable.isVerified, true),
      ),
    );

  if (availableRiders.length === 0) {
    logger.warn({ orderId }, "No available riders for assignment");
    return { success: false, error: "No riders available" };
  }

  const sorted = availableRiders
    .filter((r) => r.currentLat && r.currentLng)
    .map((r) => ({
      ...r,
      distance: haversineKm(
        storeLat,
        storeLng,
        parseFloat(r.currentLat as string),
        parseFloat(r.currentLng as string),
      ),
    }))
    .sort((a, b) => a.distance - b.distance);

  const nearest = sorted[0] ?? availableRiders[0];

  const [assignment] = await db
    .insert(deliveryAssignmentsTable)
    .values({
      orderId,
      partnerId: nearest.id,
      status: "ASSIGNED",
      distanceKm: sorted[0]?.distance.toFixed(2),
    })
    .returning();

  await db
    .update(deliveryPartnersTable)
    .set({ status: "busy" })
    .where(eq(deliveryPartnersTable.id, nearest.id));

  await transitionOrderStatus(orderId, "RIDER_ASSIGNED", `Rider ${nearest.name} assigned`);

  logger.info(
    { orderId, partnerId: nearest.id, partnerName: nearest.name },
    "Rider assigned",
  );

  return { success: true, partnerId: nearest.id };
}
