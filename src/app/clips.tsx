import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ClipsFeed } from '@/components/clips/clips-feed';

/** Clips: full screen on phones (no tab bar), inside the website frame on desktop. ?start= opens at a clip. */
export default function ClipsRoute() {
  const { start } = useLocalSearchParams<{ start?: string }>();
  return (
    <>
      <StatusBar style="light" />
      <ClipsFeed start={start} />
    </>
  );
}
