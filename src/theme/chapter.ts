/**
 * The campus chapter this build is branded for.
 *
 * Campus Hub runs one chapter per university: the school's colours and crest, always alongside
 * CaChi Cloud's own mark ("Campus Hub · RSU Chapter · by CaChi Cloud"). Another campus later is a
 * second entry here; tokens.ts builds the whole theme from `chapter.colors`.
 *
 * RSU: the colours are measured from the university's crest (green shield, purple ribbon) and its
 * website (navy), with white and gold stripes. The crest file was taken from rsu.edu.ng while the
 * ICTC review runs; swap in the official vector once the ICTC sends it.
 */

export type Chapter = {
  id: string;
  /** Full name, e.g. on the welcome page and in legal copy. */
  name: string;
  /** Short name for tight spaces ("RSU Chapter"). */
  short: string;
  /** A bundled image (the number `require` returns). */
  crest: number;
  colors: {
    /** The shield green: buttons, highlights, the one hero action. */
    green: string;
    greenDeep: string;
    greenBright: string;
    /** The ribbon purple: the secondary tone. */
    purple: string;
    purpleBright: string;
    /** The website navy: dark panels and headings. */
    navy: string;
    /** The gold stripes on the edges: small accents only. */
    gold: string;
    goldSoft: string;
  };
};

const RSU: Chapter = {
  id: 'rsu',
  name: 'Rivers State University',
  short: 'RSU',
  crest: require('../../assets/brand/rsu/rsu-crest-192-from-website.png'),
  colors: {
    green: '#067C35',
    greenDeep: '#05632A',
    greenBright: '#22B35E',
    purple: '#2E1F73',
    purpleBright: '#8C7BE6',
    navy: '#192F59',
    gold: '#E8B923',
    goldSoft: '#FFE38A',
  },
};

export const chapter: Chapter = RSU;
