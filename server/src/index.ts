import { config } from './env.js';
import { createApp, prepareDatabase } from './app.js';

await prepareDatabase(true);
const app = createApp();

const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`[arenax] API on http://127.0.0.1:${config.port} (${config.env})`);
  console.log(`[arenax] database: ${config.databaseFile}`);
  if (config.exposeOtp) console.log('[arenax] development mode: OTP codes are returned by the API');
  if (config.googleClientId) console.log('[arenax] Google sign-in: ready');
  else console.warn('[arenax] Google sign-in: NOT configured. Set GOOGLE_CLIENT_ID.');
  if (config.googleMapsApiKey) console.log('[arenax] Google Maps: ready');
  else console.warn('[arenax] Google Maps: NOT configured. Set GOOGLE_MAPS_API_KEY.');
});

function shutdown(signal: string) {
  console.log(`[arenax] ${signal} received, closing server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
