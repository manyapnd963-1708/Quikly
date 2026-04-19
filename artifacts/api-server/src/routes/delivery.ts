import { Router, type IRouter } from "express";
import {
  db,
  deliveryPartnersTable,
  deliveryAssignmentsTable,
  ordersTable,
  riderLocationLogsTable,
} from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";
import { requireAuth, requireRider, type AuthRequest } from "../middlewares/auth";
import { transitionOrderStatus } from "../lib/orderOrchestrator";
import { createAuditLog } from "../lib/audit";

const router: IRouter = Router();

router.post("/delivery/partners/register", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { name, phone, vehicleType, vehicleNumber } = req.body;

  if (!name || !phone) {
    res.status(400).json({ error: "name and phone are required" });
    return;
  }

  const [partner] = await db
    .insert(deliveryPartnersTable)
    .values({
      userId: req.user!.userId,
      name,
      phone,
      vehicleType: vehicleType ?? "bike",
      vehicleNumber,
    })
    .returning();

  res.status(201).json(partner);
});

router.get("/delivery/partners/me", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const [partner] = await db
    .select()
    .from(deliveryPartnersTable)
    .where(eq(deliveryPartnersTable.userId, req.user!.userId));

  if (!partner) {
    res.status(404).json({ error: "Partner profile not found" });
    return;
  }

  res.json(partner);
});

router.put("/delivery/partners/status", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { status, lat, lng, pincode } = req.body;

  const validStatuses = ["available", "busy", "offline"];
  if (!validStatuses.includes(status)) {
    res.status(400).json({ error: "status must be available, busy, or offline" });
    return;
  }

  const [partner] = await db
    .select()
    .from(deliveryPartnersTable)
    .where(eq(deliveryPartnersTable.userId, req.user!.userId));

  if (!partner) {
    res.status(404).json({ error: "Partner profile not found" });
    return;
  }

  const [updated] = await db
    .update(deliveryPartnersTable)
    .set({
      status,
      currentLat: lat?.toString(),
      currentLng: lng?.toString(),
      currentPincode: pincode,
    })
    .where(eq(deliveryPartnersTable.id, partner.id))
    .returning();

  res.json(updated);
});

router.put("/delivery/partners/location", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { lat, lng, orderId } = req.body;

  if (lat == null || lng == null) {
    res.status(400).json({ error: "lat and lng are required" });
    return;
  }

  const [partner] = await db
    .select()
    .from(deliveryPartnersTable)
    .where(eq(deliveryPartnersTable.userId, req.user!.userId));

  if (!partner) {
    res.status(404).json({ error: "Partner not found" });
    return;
  }

  await db
    .update(deliveryPartnersTable)
    .set({ currentLat: lat.toString(), currentLng: lng.toString() })
    .where(eq(deliveryPartnersTable.id, partner.id));

  await db.insert(riderLocationLogsTable).values({
    partnerId: partner.id,
    orderId,
    lat: lat.toString(),
    lng: lng.toString(),
  });

  res.json({ updated: true });
});

router.get("/delivery/partners/assignments", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const [partner] = await db
    .select()
    .from(deliveryPartnersTable)
    .where(eq(deliveryPartnersTable.userId, req.user!.userId));

  if (!partner) {
    res.status(404).json({ error: "Partner not found" });
    return;
  }

  const assignments = await db
    .select({
      assignment: deliveryAssignmentsTable,
      order: ordersTable,
    })
    .from(deliveryAssignmentsTable)
    .leftJoin(ordersTable, eq(deliveryAssignmentsTable.orderId, ordersTable.id))
    .where(eq(deliveryAssignmentsTable.partnerId, partner.id))
    .orderBy(desc(deliveryAssignmentsTable.createdAt));

  res.json(assignments);
});

router.post("/delivery/assignments/:id/pickup", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const assignmentId = parseInt(
    Array.isArray(req.params.id) ? req.params.id[0] : req.params.id,
    10,
  );

  const [assignment] = await db
    .update(deliveryAssignmentsTable)
    .set({ status: "PICKED_UP", pickedUpAt: new Date() })
    .where(eq(deliveryAssignmentsTable.id, assignmentId))
    .returning();

  if (!assignment) {
    res.status(404).json({ error: "Assignment not found" });
    return;
  }

  res.json(assignment);
});

router.post("/delivery/assignments/:id/deliver", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const assignmentId = parseInt(
    Array.isArray(req.params.id) ? req.params.id[0] : req.params.id,
    10,
  );

  const [assignment] = await db
    .update(deliveryAssignmentsTable)
    .set({ status: "DELIVERED", deliveredAt: new Date() })
    .where(eq(deliveryAssignmentsTable.id, assignmentId))
    .returning();

  if (!assignment) {
    res.status(404).json({ error: "Assignment not found" });
    return;
  }

  await transitionOrderStatus(assignment.orderId, "DELIVERED", "Delivered by rider");

  const [partner] = await db
    .select()
    .from(deliveryPartnersTable)
    .where(eq(deliveryPartnersTable.userId, req.user!.userId));

  if (partner) {
    await db
      .update(deliveryPartnersTable)
      .set({
        status: "available",
        totalDeliveries: partner.totalDeliveries + 1,
      })
      .where(eq(deliveryPartnersTable.id, partner.id));
  }

  res.json({ success: true, message: "Delivery confirmed" });
});

router.post("/delivery/assignments/:id/reject", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const assignmentId = parseInt(
    Array.isArray(req.params.id) ? req.params.id[0] : req.params.id,
    10,
  );
  const { reason } = req.body;

  const [assignment] = await db
    .update(deliveryAssignmentsTable)
    .set({ status: "REJECTED", rejectedAt: new Date(), rejectReason: reason })
    .where(eq(deliveryAssignmentsTable.id, assignmentId))
    .returning();

  if (!assignment) {
    res.status(404).json({ error: "Assignment not found" });
    return;
  }

  const [partner] = await db
    .select()
    .from(deliveryPartnersTable)
    .where(eq(deliveryPartnersTable.userId, req.user!.userId));

  if (partner) {
    await db
      .update(deliveryPartnersTable)
      .set({ status: "available" })
      .where(eq(deliveryPartnersTable.id, partner.id));
  }

  res.json({ success: true, message: "Assignment rejected, seeking another rider" });
});

export default router;
