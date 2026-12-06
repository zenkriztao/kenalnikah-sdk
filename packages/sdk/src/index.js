/**
 * kenalnikah-sdk: client for the public Kenal Nikah REST API.
 * Docs: https://kenalnikah.id/developers/sdk
 * @module kenalnikah-sdk
 */
export {
  KenalNikah,
  DEFAULT_BASE_URL,
  SANDBOX_BASE_URL,
  VERSION,
  newIdempotencyKey,
} from './client.js';
export { KenalNikahError, parseRetryAfter } from './errors.js';
