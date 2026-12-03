import { Redirect } from 'expo-router';

import { SugHome } from '@/components/office/sug-home';
import { useSession } from '@/store/session';

/** The students' union portal (undergraduate and postgraduate SUG): announcements and events. */
export default function SugHomeRoute() {
  const signedIn = useSession((s) => s.sug);
  if (!signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'sug' } }} />;
  return <SugHome />;
}
