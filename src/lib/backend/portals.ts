/**
 * Every portal in one table: where it lives and which database access opens it.
 *
 * To add a portal (for example CaChi HQ), add ONE entry here. The session store, the login page's
 * guards and the live sign-in all read this table. Its roles must exist in the database's
 * `app_role` enum (supabase/migrations/…01_core.sql, or a later migration that adds the value).
 *
 * No React Native imports here: the auth tests run this file in plain Node.
 */

/** The database's `public.app_role` enum. */
export type AppRole = 'student' | 'staff' | 'runner' | 'ictc' | 'sug_ug' | 'sug_pg' | 'ops' | 'hq';

type PortalRule = {
  /** The portal's home route. */
  home: string;
  /** Any one of these roles (for the user's campus, in `user_roles`) opens the portal. */
  roles: readonly AppRole[];
  /** A store membership (`vendor_members`) opens the portal. */
  vendor?: boolean;
  /** A student still being checked against the records may come in, unverified (they can't order yet). */
  claim?: boolean;
  /** A new phone number may create an account from this portal (students, through sign-up). */
  signUp?: boolean;
};

export const PORTAL_ACCESS = {
  student: { home: '/', roles: ['student'], claim: true, signUp: true },
  staff: { home: '/staff', roles: ['staff'] },
  vendor: { home: '/business', roles: [], vendor: true },
  runner: { home: '/runner', roles: ['runner'] },
  ictc: { home: '/ictc', roles: ['ictc'] },
  sug: { home: '/sug', roles: ['sug_ug', 'sug_pg'] },
  ops: { home: '/ops', roles: ['ops'] },
  // CaChi HQ, the company console above every campus (hidden from the public portal list, like ops).
  hq: { home: '/hq', roles: ['hq'] },
} as const satisfies Record<string, PortalRule>;

/** `ops` is Campus Hub's own team (the ops console); it isn't listed on the public website. */
/** `ictc` and `sug` are the university's own portals (IT centre, students' unions). */
export type Portal = keyof typeof PORTAL_ACCESS;

export const PORTALS = Object.keys(PORTAL_ACCESS) as Portal[];

export const isPortal = (value: unknown): value is Portal => typeof value === 'string' && Object.hasOwn(PORTAL_ACCESS, value);

/** Where a student stands with verification (`student_claims.status`, or none). */
export type ClaimStatus = 'none' | 'pending' | 'needs_review' | 'matched' | 'approved' | 'rejected';

/** What `my_access()` returns for the signed-in user. */
export type Access = {
  userId: string;
  campusId: string | null;
  roles: AppRole[];
  vendorIds: string[];
  claim: ClaimStatus;
};

/** May this user open this portal? */
export function canOpen(portal: Portal, access: Access): boolean {
  const rule: PortalRule = PORTAL_ACCESS[portal];
  if (rule.roles.some((r) => access.roles.includes(r))) return true;
  if (rule.vendor && access.vendorIds.length > 0) return true;
  if (rule.claim && (access.claim === 'pending' || access.claim === 'needs_review')) return true;
  return false;
}

/** Every portal this user may open. */
export const portalsFor = (access: Access): Portal[] => PORTALS.filter((p) => canOpen(p, access));
