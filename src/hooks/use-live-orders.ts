import { useEffect } from 'react';
import { AppState } from 'react-native';

import { ordersLive } from '@/lib/catalogue';
import { useEvents } from '@/store/events';
import { useOrders } from '@/store/orders';
import { useSession } from '@/store/session';

const REFRESH_MS = 20_000;

/**
 * Live orders: the buyer's orders and tickets come from the database. Loads them when someone signs
 * in (or the shared app switches between the student and staff account), then every 20 seconds
 * while the app is in front. Mounted once, in the root layout. Does nothing until orders are live.
 */
export function useLiveOrdersSync() {
  const as = useSession((s) => s.as);
  const userId = useSession((s) => s.accounts[s.as]?.userId ?? null);
  useEffect(() => {
    if (!ordersLive) return;
    if (!userId) {
      useOrders.setState({ orders: [] });
      useEvents.setState({ tickets: [] });
      return;
    }
    const sync = () => {
      void useOrders.getState().sync().catch(() => undefined);
      void useEvents.getState().sync().catch(() => undefined);
    };
    sync();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') sync();
    }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [as, userId]);
}
