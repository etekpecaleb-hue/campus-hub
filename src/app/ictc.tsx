import { Redirect } from 'expo-router';

import { IctcHome } from '@/components/office/ictc-home';
import { useSession } from '@/store/session';

/** The ICTC portal: the university's IT centre announces to students and manages the Campus Hub integration. */
export default function IctcHomeRoute() {
  const signedIn = useSession((s) => s.ictc);
  if (!signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'ictc' } }} />;
  return <IctcHome />;
}
