import type { Href } from 'expo-router';

import { dropSpots, officeSpots, type DropSpot } from '@/data/campus';
import { staffMe, staffName } from '@/data/staff';
import { me } from '@/data/user';
import { initialsOf, useProfile } from '@/store/profile';
import { useStaffMode } from '@/store/session';
import { useStaff } from '@/store/staff';

export type Account = {
  role: 'student' | 'staff';
  name: string;
  /** How the app greets you: "Tobi", or "Dr. Amadi". */
  greeting: string;
  photo?: string;
  initials: string;
  /** "Computer Science · 300L" or "Senior Lecturer · Computer Science". */
  line: string;
  /** Where deliveries can go, and where they go by default. */
  spots: DropSpot[];
  defaultSpot: string;
  home: Href;
};

/**
 * Who is using the shared app right now — a student, or a lecturer or staff member who signed in to
 * the staff portal — and where their deliveries go. Staff shop the same Market, but to their office.
 */
export function useAccount(): Account {
  const staff = useStaffMode();
  const firstName = useProfile((s) => s.firstName);
  const lastName = useProfile((s) => s.lastName);
  const photo = useProfile((s) => s.photo);
  const office = useStaff((s) => s.officeSpotId);
  if (staff) {
    return {
      role: 'staff',
      name: staffName,
      greeting: `${staffMe.title} ${staffMe.lastName}`,
      initials: staffMe.initials,
      line: `${staffMe.position} · ${staffMe.department}`,
      spots: officeSpots,
      defaultSpot: office,
      home: '/staff',
    };
  }
  return {
    role: 'student',
    name: `${firstName} ${lastName}`,
    greeting: firstName,
    photo,
    initials: initialsOf(firstName, lastName),
    line: `${me.department} · ${me.level}`,
    spots: dropSpots,
    defaultSpot: me.defaultDropSpot,
    home: '/',
  };
}
