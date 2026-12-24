import "dotenv/config";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { APP_CONFIG, MESSAGES, SHUTDOWN_SIGNALS } from "./constants/index.js";
import { User } from "./models/user.model.js";

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT) || APP_CONFIG.DEFAULT_PORT;

  await connectDatabase();
  await User.init();

  const app = createApp();
  const server = app.listen(port, () => {
    console.log(MESSAGES.SYSTEM.listening(port));
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  for (const signal of SHUTDOWN_SIGNALS) process.on(signal, shutdown);
}

startServer().catch((error) => {
  console.error(MESSAGES.SYSTEM.STARTUP_FAILED, error);
  process.exit(1);
});
