/**
 * Events and tickets for the app: organising, the door, signed passes, passing tickets on, dues.
 *
 *  · live (`isLive`): the database actions and the ticket-pass function (lib/tickets/api), as the
 *    signed-in account of the portal each call names.
 *  · mock: an in-memory stand-in from the sample events (lib/tickets/mock) for the organiser and door
 *    screens only. The student screens keep the prototype's own sample flow.
 *
 * Screens use `tickets` and the helpers here; never supabase-js or lib/backend/client.
 */
import { isLive } from '@/lib/backend';

import { ticketsApi, type TicketsApi } from './api';
import { mockTickets } from './mock';

export const tickets: TicketsApi = isLive ? ticketsApi : mockTickets;

export {
  TicketsError,
  ticketsMessage,
  type CancelResult,
  type DuesSummaryRow,
  type EventCategoryName,
  type EventPatch,
  type EventSalesRow,
  type EventStatus,
  type HostKind,
  type NewEventInput,
  type OfferState,
  type OrganiserEventRow,
  type PassResponse,
  type TicketOfferRow,
  type TierInput,
  type TierSalesRow,
} from './api';
export * from './door';
export { looksLikePass, verifyPass, type PassClaims } from './pass';
export * from './when';
