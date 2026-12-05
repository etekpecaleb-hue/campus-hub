import { Redirect } from 'expo-router';

import { HqConsole } from '@/components/hq/console';
import { useSession } from '@/store/session';

/** CaChi HQ: the company console above every campus. Its own log-in (?portal=hq), not on the public website. */
export default function HqRoute() {
  const signedIn = useSession((s) => s.hq);
  if (!signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'hq' } }} />;
  return <HqConsole />;
}
