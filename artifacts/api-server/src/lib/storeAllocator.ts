import { db, darkStoresTable, inventoryTable } from "@workspace/db";
import { eq, and, inArray, sql } from "drizzle-orm";
import { haversineKm } from "./geo";
import { logger } from "./logger";

export interface StoreCandidate {
  storeId: number;
  name: string;
  distanceKm: number;
  lat: number;
  lng: number;
  avgPickingTimeMins: number;
  avgPackingTimeMins: number;
}

export interface AllocateResult {
  store: StoreCandidate | null;
  reason?: string;
}

interface CartLineItem {
  productId: number;
  quantity: number;
}

export async function findBestStore(
  userLat: number,
  userLng: number,
  userPincode: string,
  items: CartLineItem[],
): Promise<AllocateResult> {
  const stores = await db
    .select()
    .from(darkStoresTable)
    .where(eq(darkStoresTable.isActive, true));

  if (stores.length === 0) {
    return { store: null, reason: "No active dark stores found" };
  }

  const candidates: (StoreCandidate & { hasAll: boolean })[] = [];

  for (const store of stores) {
    const storeLat = parseFloat(store.lat as string);
    const storeLng = parseFloat(store.lng as string);
    const dist = haversineKm(userLat, userLng, storeLat, storeLng);

    const maxRadius = parseFloat(store.maxDeliveryRadiusKm as string);
    if (dist > maxRadius) continue;

    const serviceable =
      (store.servicePincodes ?? []).length === 0 ||
      (store.servicePincodes ?? []).includes(userPincode);
    if (!serviceable) continue;

    const productIds = items.map((i) => i.productId);
    const inventoryRows = await db
      .select()
      .from(inventoryTable)
      .where(
        and(
          eq(inventoryTable.storeId, store.id),
          inArray(inventoryTable.productId, productIds),
        ),
      );

    const hasAll = items.every((item) => {
      const inv = inventoryRows.find((r) => r.productId === item.productId);
      if (!inv) return false;
      return inv.quantity - inv.reservedQuantity >= item.quantity;
    });

    candidates.push({
      storeId: store.id,
      name: store.name,
      distanceKm: dist,
      lat: storeLat,
      lng: storeLng,
      avgPickingTimeMins: store.avgPickingTimeMins,
      avgPackingTimeMins: store.avgPackingTimeMins,
      hasAll,
    });
  }

  const withAll = candidates.filter((c) => c.hasAll);
  const sorted = [...withAll].sort((a, b) => a.distanceKm - b.distanceKm);

  if (sorted.length > 0) {
    const best = sorted[0];
    logger.info(
      { storeId: best.storeId, distanceKm: best.distanceKm },
      "Best store allocated",
    );
    return { store: best };
  }

  const fallback = [...candidates].sort((a, b) => a.distanceKm - b.distanceKm);
  if (fallback.length > 0) {
    logger.warn(
      { storeId: fallback[0].storeId },
      "Fallback store allocated (partial stock)",
    );
    return { store: fallback[0], reason: "partial_stock_available" };
  }

  return { store: null, reason: "No stores can service this location" };
}
