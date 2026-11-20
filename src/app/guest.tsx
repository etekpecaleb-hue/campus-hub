import { Redirect } from 'expo-router';
import { useEffect } from 'react';

import { useSession } from '@/store/session';

/**
 * `/guest` turns guest mode on and opens the guest home. Every "Explore as a guest" link points here,
 * so the website, the log-in page, the phone welcome screen (and shared links) all work the same way.
 */
export default function GuestEntry() {
  const signedIn = useSession((s) => s.student || s.staff);
  const guest = useSession((s) => s.guest);
  useEffect(() => {
    if (!signedIn) useSession.getState().enterGuest();
  }, [signedIn]);
  if (signedIn || guest) return <Redirect href="/" />;
  return null;
}
