import { WebSocketServer, WebSocket } from "ws";
import { IncomingMessage } from "http";
import { logger } from "./logger";
import { verifyToken } from "./jwt";

interface Client {
  ws: WebSocket;
  userId: number;
  role: string;
  subscriptions: Set<string>;
}

const clients = new Map<string, Client>();

let wss: WebSocketServer | null = null;

export function initWebSocketServer(server: import("http").Server): WebSocketServer {
  wss = new WebSocketServer({ server, path: "/api/ws" });

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url ?? "", "http://localhost");
    const token = url.searchParams.get("token");
    const clientId = `${Date.now()}-${Math.random()}`;

    let userId = 0;
    let role = "guest";

    if (token) {
      try {
        const payload = verifyToken(token);
        userId = payload.userId;
        role = payload.role;
      } catch {
        logger.warn({ clientId }, "WebSocket invalid token");
      }
    }

    clients.set(clientId, { ws, userId, role, subscriptions: new Set() });
    logger.info({ clientId, userId }, "WebSocket client connected");

    ws.send(JSON.stringify({ type: "CONNECTED", clientId, userId }));

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === "SUBSCRIBE_ORDER" && msg.orderId) {
          clients.get(clientId)?.subscriptions.add(`order:${msg.orderId}`);
          ws.send(JSON.stringify({ type: "SUBSCRIBED", channel: `order:${msg.orderId}` }));
        }

        if (msg.type === "RIDER_LOCATION" && msg.lat && msg.lng) {
          broadcastToChannel(`rider:${userId}`, {
            type: "RIDER_LOCATION_UPDATE",
            riderId: userId,
            lat: msg.lat,
            lng: msg.lng,
            orderId: msg.orderId,
            timestamp: new Date().toISOString(),
          });
        }
      } catch {
        ws.send(JSON.stringify({ type: "ERROR", message: "Invalid message format" }));
      }
    });

    ws.on("close", () => {
      clients.delete(clientId);
      logger.info({ clientId }, "WebSocket client disconnected");
    });

    ws.on("error", (err) => {
      logger.warn({ clientId, err: err.message }, "WebSocket error");
      clients.delete(clientId);
    });
  });

  return wss;
}

export function broadcastToChannel(channel: string, payload: unknown): void {
  const message = JSON.stringify(payload);
  for (const [, client] of clients) {
    if (
      client.ws.readyState === WebSocket.OPEN &&
      client.subscriptions.has(channel)
    ) {
      client.ws.send(message);
    }
  }
}

export function broadcastOrderUpdate(orderId: number, data: unknown): void {
  broadcastToChannel(`order:${orderId}`, {
    type: "ORDER_UPDATE",
    orderId,
    data,
    timestamp: new Date().toISOString(),
  });
}
