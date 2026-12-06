import app from "./app";
import { logger } from "./lib/logger";
import { cleanupExpiredMessages } from "./lib/mongo";

const rawPort = process.env["API_PORT"];

if (!rawPort) {
  throw new Error(
    "API_PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid API_PORT value: "${rawPort}"`);
}

void cleanupExpiredMessages();

const cleanupTimer = setInterval(() => {
  void cleanupExpiredMessages();
}, 60 * 60 * 1000);

cleanupTimer.unref();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});