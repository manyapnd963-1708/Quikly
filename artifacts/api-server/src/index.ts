import http from "http";
import app from "./app";
import { logger } from "./lib/logger";
import { initWebSocketServer } from "./lib/websocket";
import { startSchedulers } from "./lib/schedulers";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = http.createServer(app);

initWebSocketServer(server);
startSchedulers();

server.listen(port, () => {
  logger.info({ port }, "ZeptoClone API Server listening");
  logger.info("WebSocket server initialized at /api/ws");
  logger.info("Background schedulers started");
});

server.on("error", (err) => {
  logger.error({ err }, "Server error");
  process.exit(1);
});
