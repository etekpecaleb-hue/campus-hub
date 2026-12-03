import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ClipsFeed } from '@/components/clips/clips-feed';

/** Trends (short campus videos): full screen on phones (no tab bar), inside the website frame on desktop. ?start= opens at a clip. */
export default function TrendsRoute() {
  const { start } = useLocalSearchParams<{ start?: string }>();
  return (
    <>
      <StatusBar style="light" />
      <ClipsFeed start={start} />
    </>
  );
}
