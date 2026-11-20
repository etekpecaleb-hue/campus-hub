import { useLocalSearchParams } from 'expo-router';

import { GuidePlace } from '@/components/guide/guide-place';

/** One place or office in the Campus Guide. */
export default function GuidePlaceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <GuidePlace id={id} />;
}
