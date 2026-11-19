import { Redirect } from 'expo-router';

import { OpsConsole } from '@/components/ops/console';
import { useSession } from '@/store/session';

/** Campus Hub's ops console, for the team running a campus. Its own log-in, not on the public website. */
export default function OpsRoute() {
  const signedIn = useSession((s) => s.ops);
  if (!signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'ops' } }} />;
  return <OpsConsole />;
}
