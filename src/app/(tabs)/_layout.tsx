import { Tabs } from 'expo-router/js-tabs';

import { HubTabBar } from '@/components/tab-bar';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <HubTabBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      {/* "Notices" in the bar (it shows the selected tab's name, and "Announcements" doesn't fit beside six icons). */}
      <Tabs.Screen name="announcements" options={{ title: 'Notices' }} />
      <Tabs.Screen name="feed" options={{ title: 'Feed' }} />
      <Tabs.Screen name="market" options={{ title: 'Market' }} />
      <Tabs.Screen name="map" options={{ title: 'Map' }} />
      <Tabs.Screen name="library" options={{ title: 'Library' }} />
      <Tabs.Screen name="chats" options={{ title: 'Chats' }} />
      {/* Not in the phone tab bar: Hub opens from the feed, Me from your photo (top-left). */}
      <Tabs.Screen name="hub" options={{ title: 'Hub' }} />
      <Tabs.Screen name="me" options={{ title: 'Me' }} />
    </Tabs>
  );
}
