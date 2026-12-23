import { config } from './env.js';
import { createApp, prepareDatabase } from './app.js';
import { deliveryStatus } from './services/otpDelivery.js';

await prepareDatabase(true);
const app = createApp();

const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`[arenax] API on http://127.0.0.1:${config.port} (${config.env})`);
  console.log(`[arenax] database: ${config.databaseFile}`);
  const delivery = deliveryStatus();
  const ready = Object.entries(delivery).filter(([, on]) => on).map(([name]) => name);
  if (ready.length) console.log(`[arenax] OTP delivery providers: ${ready.join(', ')}`);
  else if (config.env !== 'production') console.log('[arenax] development mode: no OTP provider set, codes go to this server log only');
  else console.warn('[arenax] WARNING: no OTP delivery provider is set. OTP sign-in will fail in production.');
});

function shutdown(signal: string) {
  console.log(`[arenax] ${signal} received, closing server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
