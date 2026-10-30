/**
 * Prototype photography (Unsplash, free licence). In production these become
 * vendor/student uploads served from our CDN — same sizing rules apply.
 */
export const photos = {
  // Vendors
  jollof: 'photo-1665332195309-9d75071138f0',
  suya: 'photo-1597354060917-2c56d7467f73',
  skewers: 'photo-1603360946369-dc9bb6258143',
  shawarma: 'photo-1699728088614-7d1d4277414b',
  smoothie: 'photo-1759428981568-9748d27b85c7',
  pies: 'photo-1778449470133-5ce3092a6c09',
  grocery: 'photo-1670684684445-a4504dca0bbc',
  printer: 'photo-1503694978374-8a2fa686963a',
  laundry: 'photo-1582735689369-4fe89db7114c',
  braids: 'photo-1763048208932-cbe149724374',
  headphones: 'photo-1583394838336-acd977736f90',
  books: 'photo-1532012197267-da84d127e765',
  // Campus life
  sunset: 'photo-1671120707012-0f8a38c71268',
  football: 'photo-1652665314612-c48e10a01598',
  dance: 'photo-1560172859-9db9c0b99820',
  hackathon: 'photo-1563461660947-507ef49e9c47',
  celebration: 'photo-1515657241610-a6b33f0f6c5a',
  festival: 'photo-1509099896299-af46ad97ff57',
  crowd: 'photo-1505147634308-9b83c4cb46b4',
  studying: 'photo-1758525860449-fa3602fceb31',
  charger: 'photo-1756043827116-5764e6d23d85',
  campusAerial: 'photo-1638636214032-581196ffd400',
  graduation: 'photo-1686213011624-8578b598ef0f',
  // Products (shelf stores)
  androidPhone: 'photo-1612442443556-09b5b309e637',
  androidSilver: 'photo-1480694313141-fce5e697ee25',
  phonesPair: 'photo-1640936343842-268f9d87e764',
  iphone11: 'photo-1591337676887-a217a6970a8a',
  iphonePro: 'photo-1592750475338-74b7b21085ab',
  phoneCharger: 'photo-1583863788434-e58a36330cf0',
  cable: 'photo-1595756630452-736bc8ef3693',
  earbuds: 'photo-1606220588913-b3aacb4d2f46',
  airpods: 'photo-1572569511254-d8f925fe2cbb',
  headset: 'photo-1590658268037-6bf12165a8df',
  powerBank: 'photo-1760708825913-65a50b3dc39b',
  powerBankGreen: 'photo-1566554738544-d962991c3fee',
  phoneCases: 'photo-1535157412991-2ef801c1748b',
  deskFan: 'photo-1601084195907-44baaa49dabd',
  whiteFan: 'photo-1565151443833-29bf2ba5dd8d',
  miniFan: 'photo-1564510182791-29645da7fac4',
  kettle: 'photo-1594213114663-d94db9b17125',
  hotPlate: 'photo-1578845425669-b6562f83b11e',
  lantern: 'photo-1546484953-6d9a8d66cc56',
  powerStrip: 'photo-1581558775369-0fe7925f0035',
  speaker: 'photo-1608043152269-423dbba4e7e1',
  laptop: 'photo-1541807084-5c52b6b3adef',
  sneakersCanvas: 'photo-1525966222134-fcfa99b8ae77',
  sneakersRed: 'photo-1542291026-7eec264c27ff',
  denimJacket: 'photo-1611312449408-fcece27cdbb7',
  backpack: 'photo-1553062407-98eeb64c6a62',
  teeWhite: 'photo-1581655353564-df123a1eb820',
  teeBlack: 'photo-1618354691373-d851c5c3a990',
  noodles: 'photo-1788519036479-4745805551e2',
  calculator: 'photo-1574607383077-47ddc2dc51c4',
  // People (portraits)
  amaka: 'photo-1756588534346-e8899364757b',
  zainab: 'photo-1743871698163-a2e470d8eac7',
  ngozi: 'photo-1534470717-233b39a41c54',
  ifeoma: 'photo-1505421031134-e57263cae630',
  ada: 'photo-1620424037570-15137a4a562d',
  seyi: 'photo-1618051438543-9f85cab01c60',
  femi: 'photo-1598547461182-45d03f6661e4',
  tunde: 'photo-1542276677-0aab41a6190f',
  chidi: 'photo-1670930775415-8c4c5bd0add1',
  kemi: 'photo-1668752515680-075bf648d8fa',
  tobi: 'photo-1620829813573-7c9e1877706f',
} as const;

export type PhotoId = (typeof photos)[keyof typeof photos];

/**
 * Sized, compressed image URL. Always ask for the size you display (never the original),
 * let the CDN pick WebP/AVIF, and drop quality further in Data Saver mode.
 */
export function photoUrl(id: string, opts: { width: number; height?: number; faces?: boolean; saver?: boolean }) {
  // A photo the student just took or picked (file://, blob:, data: or a full URL) is used as it is.
  if (/^(file|blob|data|content|ph|https?):/.test(id)) return id;
  const scale = opts.saver ? 1 : 2; // retina only when data allows
  const w = Math.round(opts.width * scale);
  const h = opts.height ? Math.round(opts.height * scale) : undefined;
  const q = opts.saver ? 35 : 65;
  return (
    `https://images.unsplash.com/${id}?w=${w}` +
    (h ? `&h=${h}` : '') +
    `&fit=crop${opts.faces ? '&crop=faces' : ''}&q=${q}&auto=format`
  );
}
