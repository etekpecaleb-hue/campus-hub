/**
 * Delivery dispatch in the app: offers and assignment, the runner app's jobs, seal scans, the
 * code fallback and live location. Live once orders are (`ordersLive`: Supabase keys and live
 * payments), since a delivery exists only for a paid server order; mock mode keeps the prototype's
 * simulation (store/runner, the order screen's timers) exactly as it was.
 *
 * Screens use these exports, never supabase-js: the HTTP calls get their token through
 * `setDispatchAuth` (registered by lib/backend) and live location goes through `database()`.
 */
import { ordersLive } from '@/lib/catalogue';

export const dispatchLive = ordersLive;

export { dispatchApi, dispatchMessage, DispatchError, type DispatchAs } from './api';
export { alongRoute, arrivalLabel, arrivalMinutes, minutesFor } from './geo';
export * from './map';
