import { create } from 'zustand';

import { eventById } from '@/data/events';
import { naira } from '@/lib/format';
import { useNotifications } from '@/store/notifications';
import type { PaymentMethod } from '@/store/orders';

export type Ticket = {
  id: string;
  eventId: string;
  tierId: string;
  qty: number;
  /** What the door scanner reads. Unique per order; each admits `qty` people. */
  code: string;
  holder: string;
  total: number;
  payment?: PaymentMethod;
  /** Device timestamp; shown through `clockTime` like every other stored time. */
  boughtAt: number;
  /** Sent to a friend: they get a fresh code and this one stops working at the gate. */
  transferredTo?: string;
};

export type DuesReceipt = { receipt: string; total: number; payment: PaymentMethod; paidAt: number };

type EventsState = {
  tickets: Ticket[];
  interested: Record<string, boolean>;
  dues: Record<string, DuesReceipt>;
  buy: (ticket: Omit<Ticket, 'id' | 'code' | 'boughtAt'>) => string;
  toggleInterested: (eventId: string) => void;
  transfer: (ticketId: string, personId: string) => void;
  payDues: (duesId: string, prefix: string, total: number, payment: PaymentMethod) => DuesReceipt;
};

// No 0/O or 1/I — codes get read out loud at the door.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const chunk = (n: number) => Array.from({ length: n }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

const yesterday = Date.now() - 22 * 60 * 60 * 1000;

export const useEvents = create<EventsState>((set) => ({
  tickets: [
    {
      id: 'TK-7Q4M',
      eventId: 'football-final',
      tierId: 'open',
      qty: 1,
      code: 'RSU-7Q4M-K92X',
      holder: 'Tobi Adeyemi',
      total: 0,
      boughtAt: yesterday,
    },
  ],
  interested: { 'culture-night': true },
  dues: {},

  transfer: (ticketId, personId) => set((s) => ({ tickets: s.tickets.map((tk) => (tk.id === ticketId ? { ...tk, transferredTo: personId } : tk)) })),

  buy: (input) => {
    const id = `TK-${chunk(4)}`;
    const ticket: Ticket = { ...input, id, code: `RSU-${id.slice(3)}-${chunk(4)}`, boughtAt: Date.now() };
    set((s) => ({ tickets: [ticket, ...s.tickets] }));
    const event = eventById(input.eventId);
    useNotifications.getState().push({
      kind: 'campus',
      icon: 'ticket',
      photo: event?.photo,
      title: `You’re going to ${event?.title ?? 'the event'}`,
      body: `${input.qty} ticket${input.qty > 1 ? 's' : ''} saved · we’ll remind you 2 hours before`,
      href: `/ticket/${id}`,
    });
    return id;
  },
  toggleInterested: (eventId) => set((s) => ({ interested: { ...s.interested, [eventId]: !s.interested[eventId] } })),
  payDues: (duesId, prefix, total, payment) => {
    const receipt: DuesReceipt = { receipt: `${prefix}-${chunk(6)}`, total, payment, paidAt: Date.now() };
    set((s) => ({ dues: { ...s.dues, [duesId]: receipt } }));
    useNotifications.getState().push({
      kind: 'account',
      icon: 'receipt',
      title: `Payment received: ${naira(total)} dues`,
      body: `Receipt ${receipt.receipt} — the executives can see it now`,
      href: `/dues/${duesId}`,
    });
    return receipt;
  },
}));
