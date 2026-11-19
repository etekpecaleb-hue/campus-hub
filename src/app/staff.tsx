import { Redirect } from 'expo-router';
import { useEffect } from 'react';

import { StaffHome } from '@/components/staff/staff-home';
import { useSession } from '@/store/session';

/** The staff portal: lecturers and staff order to their office; lecturers also reach their classes. */
export default function StaffRoute() {
  const signedIn = useSession((s) => s.staff);
  const shopAs = useSession((s) => s.shopAs);
  // Coming here makes the shared app (Market, checkout, orders) yours as a staff member.
  useEffect(() => {
    if (signedIn) shopAs('staff');
  }, [signedIn, shopAs]);
  if (!signedIn) return <Redirect href={{ pathname: '/login', params: { portal: 'staff' } }} />;
  return <StaffHome />;
}
