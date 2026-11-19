/** Links people can copy or send. One place to change once Campus Hub's public address is final. */
const ORIGIN = 'https://campushub.cachicloud.com';
/** The site's host name, for telling our own links from other sites'. */
export const SITE_HOST = ORIGIN.replace(/^https?:\/\//, '');

export const postLink = (id: string) => `${ORIGIN}/p/${id}`;
export const productLink = (id: string) => `${ORIGIN}/product/${id}`;
export const storeLink = (vendorId: string) => `${ORIGIN}/store/${vendorId}`;
export const listingLink = (id: string) => `${ORIGIN}/listing/${id}`;
export const eventLink = (id: string) => `${ORIGIN}/event/${id}`;
export const profileLink = (personId: string) => `${ORIGIN}/u/${personId}`;
/** Joins a group or community straight from the link. */
export const inviteLink = (id: string) => `${ORIGIN}/invite/${id}`;
export const communityLink = (id: string) => `${ORIGIN}/c/${id}`;

/** A short quote for a shared message: the first line, cut at a word near `max` characters. */
export function snippet(text: string, max = 80) {
  const line = text.split('\n')[0].trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20))}…`;
}
