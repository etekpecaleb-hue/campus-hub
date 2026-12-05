/** Where Supabase keeps each portal's sign-in on the web: the browser's localStorage. */
export const authStorage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined;
