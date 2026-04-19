import { db, auditLogsTable } from "@workspace/db";
import { logger } from "./logger";

interface AuditParams {
  entityType: string;
  entityId: string | number;
  action: string;
  actorId?: string | number;
  actorRole?: string;
  beforeState?: unknown;
  afterState?: unknown;
  metadata?: unknown;
  ipAddress?: string;
}

export async function createAuditLog(params: AuditParams): Promise<void> {
  try {
    await db.insert(auditLogsTable).values({
      entityType: params.entityType,
      entityId: String(params.entityId),
      action: params.action,
      actorId: params.actorId ? String(params.actorId) : null,
      actorRole: params.actorRole,
      beforeState: params.beforeState
        ? JSON.stringify(params.beforeState)
        : null,
      afterState: params.afterState ? JSON.stringify(params.afterState) : null,
      metadata: params.metadata ? JSON.stringify(params.metadata) : null,
      ipAddress: params.ipAddress,
    });
  } catch (err) {
    logger.error({ err, params }, "Failed to write audit log");
  }
}
