import { Redirect } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform } from 'react-native';

import { BUSINESS_NAV, BusinessShell, useNewOrderCount, useOrderFeed } from '@/components/business/shell';
import { StoreGate } from '@/components/business/store-gate';
import { PillTabBar } from '@/components/tab-bar';
import type { IconName } from '@/components/ui/icon';
import { isLive } from '@/lib/backend/config';
import { useSession } from '@/store/session';

const ICONS = Object.fromEntries(BUSINESS_NAV.map((n) => [n.route, n.icon])) as Record<string, [IconName, IconName]>;

function BusinessTabBar(props: BottomTabBarProps) {
  const newOrders = useNewOrderCount();
  return <PillTabBar {...props} icons={ICONS} badges={{ orders: newOrders }} />;
}

/** Campus Hub for Business — the vendor's own area, with its own navigation and its own log-in. */
export default function BusinessLayout() {
  useOrderFeed();
  const signedIn = useSession((s) => s.vendor);
  // Live phones need a real sign-in too; the mock phone app opens the dashboard straight away.
  if ((Platform.OS === 'web' || isLive) && !signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'vendor' } }} />;
  return (
    <BusinessShell>
      <StoreGate>
        <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <BusinessTabBar {...props} />}>
          {BUSINESS_NAV.map((n) => (
            <Tabs.Screen key={n.route} name={n.route} options={{ title: n.label }} />
          ))}
        </Tabs>
      </StoreGate>
    </BusinessShell>
  );
}
