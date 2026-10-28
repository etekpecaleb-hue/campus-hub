import type { GradientName } from '@/theme/tokens';

import { photos } from './photos';

export type CategoryId = 'food' | 'drinks' | 'groceries' | 'printing' | 'laundry' | 'beauty' | 'gadgets' | 'books';

export type Category = { id: CategoryId; label: string; emoji: string; gradient: GradientName };

export const categories: Category[] = [
  { id: 'food', label: 'Food', emoji: '🍛', gradient: 'ember' },
  { id: 'drinks', label: 'Drinks', emoji: '🥤', gradient: 'coral' },
  { id: 'groceries', label: 'Groceries', emoji: '🛒', gradient: 'gold' },
  { id: 'printing', label: 'Printing', emoji: '🖨️', gradient: 'dusk' },
  { id: 'laundry', label: 'Laundry', emoji: '🧺', gradient: 'coral' },
  { id: 'beauty', label: 'Beauty', emoji: '💅🏾', gradient: 'raspberry' },
  { id: 'gadgets', label: 'Gadgets', emoji: '🎧', gradient: 'night' },
  { id: 'books', label: 'Books', emoji: '📚', gradient: 'magma' },
];

export type MenuItem = {
  id: string;
  name: string;
  desc?: string;
  price: number;
  emoji: string;
  popular?: boolean;
  soldOut?: boolean;
};

export type Fulfillment = 'pickup' | 'delivery';

export type Vendor = {
  id: string;
  name: string;
  tagline: string;
  category: CategoryId;
  emoji: string;
  /** Cover photo id (see photos.ts). */
  cover: string;
  gradient: GradientName;
  rating: number;
  reviews: number;
  prepMins: [number, number];
  deliveryMins: number;
  deliveryFee: number;
  freeDeliveryOver?: number;
  fulfillment: Fulfillment[];
  placeId: string;
  location: string;
  isOpen: boolean;
  opensAt?: string;
  sponsored?: boolean;
  promo?: string;
  verified: boolean;
  menu: { title: string; items: MenuItem[] }[];
};

export const vendors: Vendor[] = [
  {
    id: 'iya-basira',
    cover: photos.jollof,
    name: 'Iya Basira’s Kitchen',
    tagline: 'Home-style rice, swallow & soups',
    category: 'food',
    emoji: '🍲',
    gradient: 'flame',
    rating: 4.8,
    reviews: 1240,
    prepMins: [15, 20],
    deliveryMins: 25,
    deliveryFee: 500,
    freeDeliveryOver: 5000,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'food-court',
    location: 'Food Court · Stall 4',
    isOpen: true,
    promo: 'Free delivery on orders above ₦5,000',
    verified: true,
    menu: [
      {
        title: 'Rice',
        items: [
          { id: 'ib-jollof', name: 'Jollof Rice & Chicken', desc: 'Smoky party jollof, fried chicken, coleslaw', price: 2500, emoji: '🍛', popular: true },
          { id: 'ib-fried', name: 'Fried Rice & Turkey', desc: 'Veggie fried rice with peppered turkey', price: 3200, emoji: '🍗' },
          { id: 'ib-ofada', name: 'Ofada Rice & Ayamase', desc: 'Local rice, green pepper stew, assorted', price: 2800, emoji: '🌶️', popular: true },
        ],
      },
      {
        title: 'Swallow',
        items: [
          { id: 'ib-amala', name: 'Amala, Ewedu & Gbegiri', desc: 'With beef and stew', price: 1800, emoji: '🥣', popular: true },
          { id: 'ib-poundo', name: 'Pounded Yam & Egusi', desc: 'With goat meat', price: 2400, emoji: '🍲' },
          { id: 'ib-eba', name: 'Eba & Okra Soup', desc: 'With fish', price: 1600, emoji: '🥘', soldOut: true },
        ],
      },
      {
        title: 'Extras',
        items: [
          { id: 'ib-dodo', name: 'Dodo (Fried Plantain)', price: 500, emoji: '🍌' },
          { id: 'ib-moimoi', name: 'Moi Moi', price: 600, emoji: '🫔' },
          { id: 'ib-chicken', name: 'Extra Chicken', price: 1200, emoji: '🍗' },
        ],
      },
      {
        title: 'Drinks',
        items: [
          { id: 'ib-zobo', name: 'Zobo (50cl)', price: 500, emoji: '🧃' },
          { id: 'ib-chapman', name: 'Chapman', price: 900, emoji: '🍹' },
          { id: 'ib-water', name: 'Table Water', price: 200, emoji: '💧' },
        ],
      },
    ],
  },
  {
    id: 'grill-masters',
    cover: photos.suya,
    name: 'Grill Masters Suya',
    tagline: 'Suya, shawarma & late-night grills',
    category: 'food',
    emoji: '🍢',
    gradient: 'magma',
    rating: 4.7,
    reviews: 860,
    prepMins: [10, 15],
    deliveryMins: 20,
    deliveryFee: 500,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'food-court',
    location: 'Food Court · Grill Corner',
    isOpen: true,
    sponsored: true,
    promo: '2-for-1 beef suya every Friday',
    verified: true,
    menu: [
      {
        title: 'Suya',
        items: [
          { id: 'gm-beef', name: 'Beef Suya', desc: 'Yaji-spiced, onions, tomatoes', price: 1500, emoji: '🍢', popular: true },
          { id: 'gm-chicken', name: 'Chicken Suya', price: 2000, emoji: '🍗' },
          { id: 'gm-ram', name: 'Ram Suya', price: 2500, emoji: '🔥' },
          { id: 'gm-kilishi', name: 'Kilishi Pack', price: 1800, emoji: '🥓' },
        ],
      },
      {
        title: 'Shawarma',
        items: [
          { id: 'gm-shawarma', name: 'Beef Shawarma', desc: 'One sausage, extra cream', price: 3000, emoji: '🌯', popular: true },
          { id: 'gm-shawarma-2', name: 'Chicken Shawarma (2 sausages)', price: 3500, emoji: '🌯' },
        ],
      },
      {
        title: 'Sides',
        items: [
          { id: 'gm-asun', name: 'Peppered Asun', price: 2200, emoji: '🌶️' },
          { id: 'gm-chips', name: 'Fries', price: 1000, emoji: '🍟' },
        ],
      },
    ],
  },
  {
    id: 'campus-brew',
    cover: photos.smoothie,
    name: 'Campus Brew',
    tagline: 'Smoothies, parfaits & cold drinks',
    category: 'drinks',
    emoji: '🥤',
    gradient: 'peach',
    rating: 4.9,
    reviews: 530,
    prepMins: [5, 10],
    deliveryMins: 18,
    deliveryFee: 400,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'library',
    location: 'Beside the Library',
    isOpen: true,
    promo: 'Exam-week combo: smoothie + parfait ₦3,300',
    verified: true,
    menu: [
      {
        title: 'Smoothies',
        items: [
          { id: 'cb-mango', name: 'Mango Smoothie', price: 1800, emoji: '🥭', popular: true },
          { id: 'cb-berry', name: 'Berry Banana Blast', price: 2000, emoji: '🍓' },
          { id: 'cb-juice', name: 'Pineapple-Ginger Juice', price: 1200, emoji: '🍍' },
        ],
      },
      {
        title: 'Treats',
        items: [
          { id: 'cb-parfait', name: 'Yoghurt Parfait', desc: 'Granola, fruits, honey', price: 2000, emoji: '🍨', popular: true },
          { id: 'cb-kunu', name: 'Tigernut Milk (Kunu Aya)', price: 1000, emoji: '🥛' },
          { id: 'cb-coffee', name: 'Iced Coffee', price: 1500, emoji: '☕' },
        ],
      },
    ],
  },
  {
    id: 'mama-t',
    cover: photos.pies,
    name: 'Mama T Snacks',
    tagline: 'Meat pie, puff-puff & small chops',
    category: 'food',
    emoji: '🥟',
    gradient: 'blush',
    rating: 4.6,
    reviews: 410,
    prepMins: [5, 10],
    deliveryMins: 20,
    deliveryFee: 400,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'kuti',
    location: 'Kuti Hall shops',
    isOpen: false,
    opensAt: '4:00 PM',
    verified: true,
    menu: [
      {
        title: 'Snacks',
        items: [
          { id: 'mt-pie', name: 'Meat Pie', price: 700, emoji: '🥟', popular: true },
          { id: 'mt-puff', name: 'Puff-Puff (10 pcs)', price: 500, emoji: '🍩', popular: true },
          { id: 'mt-roll', name: 'Sausage Roll', price: 600, emoji: '🌭' },
          { id: 'mt-egg', name: 'Egg Roll', price: 700, emoji: '🥚' },
          { id: 'mt-chin', name: 'Chin-Chin Pack', price: 800, emoji: '🍪' },
        ],
      },
    ],
  },
  {
    id: 'freshmart',
    cover: photos.grocery,
    name: 'FreshMart Mini-Mart',
    tagline: 'Provisions & toiletries, delivered to your room',
    category: 'groceries',
    emoji: '🛒',
    gradient: 'gold',
    rating: 4.5,
    reviews: 320,
    prepMins: [10, 15],
    deliveryMins: 25,
    deliveryFee: 500,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'gate',
    location: 'Near Main Gate',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Provisions',
        items: [
          { id: 'fm-noodles', name: 'Instant Noodles (5 pack)', price: 2000, emoji: '🍜', popular: true },
          { id: 'fm-bread', name: 'Agege Bread', price: 1200, emoji: '🍞' },
          { id: 'fm-eggs', name: 'Eggs (half crate)', price: 3000, emoji: '🥚' },
          { id: 'fm-milk', name: 'Powdered Milk (tin)', price: 1500, emoji: '🥛' },
          { id: 'fm-cereal', name: 'Cornflakes', price: 2800, emoji: '🥣' },
        ],
      },
      {
        title: 'Toiletries',
        items: [
          { id: 'fm-paste', name: 'Toothpaste', price: 900, emoji: '🪥' },
          { id: 'fm-tissue', name: 'Tissue Roll', price: 400, emoji: '🧻' },
          { id: 'fm-soap', name: 'Detergent (500g)', price: 1000, emoji: '🧴' },
        ],
      },
    ],
  },
  {
    id: 'printpro',
    cover: photos.printer,
    name: 'PrintPro Hub',
    tagline: 'Printing, binding & project work',
    category: 'printing',
    emoji: '🖨️',
    gradient: 'dusk',
    rating: 4.7,
    reviews: 690,
    prepMins: [10, 30],
    deliveryMins: 30,
    deliveryFee: 300,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'library',
    location: 'Library basement',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Printing',
        items: [
          { id: 'pp-bw', name: 'B/W Printing (per page)', price: 50, emoji: '📄', popular: true },
          { id: 'pp-colour', name: 'Colour Printing (per page)', price: 200, emoji: '🎨' },
          { id: 'pp-copy', name: 'Photocopy (per page)', price: 30, emoji: '📑' },
        ],
      },
      {
        title: 'Finishing',
        items: [
          { id: 'pp-spiral', name: 'Spiral Binding', price: 800, emoji: '📘', popular: true },
          { id: 'pp-laminate', name: 'Lamination', price: 300, emoji: '🪪' },
          { id: 'pp-hardcover', name: 'Project Hardcover Binding', price: 4500, emoji: '📕' },
        ],
      },
    ],
  },
  {
    id: 'freshfold',
    cover: photos.laundry,
    name: 'FreshFold Laundry',
    tagline: 'We pick up from your hostel, fresh in 48h',
    category: 'laundry',
    emoji: '🧺',
    gradient: 'coral',
    rating: 4.6,
    reviews: 275,
    prepMins: [1440, 2880],
    deliveryMins: 60,
    deliveryFee: 500,
    fulfillment: ['delivery'],
    placeId: 'gate',
    location: 'Off-campus · pickup & drop',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Laundry',
        items: [
          { id: 'ff-bag', name: 'Wash & Fold (per bag)', price: 3500, emoji: '🧺', popular: true },
          { id: 'ff-shirt', name: 'Wash & Iron (per shirt)', price: 400, emoji: '👔' },
          { id: 'ff-duvet', name: 'Duvet / Bedsheet', price: 2500, emoji: '🛏️' },
          { id: 'ff-express', name: 'Express 24h', price: 1000, emoji: '⚡' },
        ],
      },
    ],
  },
  {
    id: 'glow-studio',
    cover: photos.braids,
    name: 'Glow Studio',
    tagline: 'Hair, nails & barbing — book a slot',
    category: 'beauty',
    emoji: '💅🏾',
    gradient: 'raspberry',
    rating: 4.8,
    reviews: 380,
    prepMins: [30, 60],
    deliveryMins: 0,
    deliveryFee: 0,
    fulfillment: ['pickup'],
    placeId: 'bello',
    location: 'Bello Hall, shop 3',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Services',
        items: [
          { id: 'gs-barb', name: 'Barbing (low cut)', price: 2000, emoji: '💈', popular: true },
          { id: 'gs-knotless', name: 'Knotless Braids (mid)', price: 15000, emoji: '💇🏾‍♀️' },
          { id: 'gs-wig', name: 'Wig Install', price: 8000, emoji: '👩🏾' },
          { id: 'gs-mani', name: 'Manicure', price: 3000, emoji: '💅🏾' },
        ],
      },
    ],
  },
  {
    id: 'gadget-corner',
    cover: photos.headphones,
    name: 'Gadget Corner',
    tagline: 'Chargers, earbuds & phone accessories',
    category: 'gadgets',
    emoji: '🎧',
    gradient: 'night',
    rating: 4.4,
    reviews: 190,
    prepMins: [5, 10],
    deliveryMins: 25,
    deliveryFee: 500,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'sports',
    location: 'Sports Complex arcade',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Accessories',
        items: [
          { id: 'gc-charger', name: 'Fast Charger (20W)', price: 6500, emoji: '🔌', popular: true },
          { id: 'gc-cable', name: 'USB-C Cable', price: 2500, emoji: '🪢' },
          { id: 'gc-buds', name: 'Wireless Earbuds', price: 12000, emoji: '🎧' },
          { id: 'gc-power', name: 'Power Bank 10,000mAh', price: 15000, emoji: '🔋', popular: true },
          { id: 'gc-case', name: 'Phone Case', price: 3000, emoji: '📱' },
        ],
      },
    ],
  },
  {
    id: 'bookworm',
    cover: photos.books,
    name: 'Bookworm Store',
    tagline: 'Textbooks, past questions & lab gear',
    category: 'books',
    emoji: '📚',
    gradient: 'magma',
    rating: 4.6,
    reviews: 240,
    prepMins: [5, 10],
    deliveryMins: 25,
    deliveryFee: 400,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'science',
    location: 'Faculty of Science foyer',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Study',
        items: [
          { id: 'bw-pq', name: 'Past Questions Pack · CSC 300L', price: 1500, emoji: '📝', popular: true },
          { id: 'bw-gst', name: 'GST 101 Textbook', price: 3500, emoji: '📗' },
          { id: 'bw-notes', name: 'A4 Notebooks (5)', price: 2500, emoji: '📓' },
          { id: 'bw-calc', name: 'Scientific Calculator', price: 9500, emoji: '🧮' },
          { id: 'bw-coat', name: 'Lab Coat', price: 6000, emoji: '🥼' },
        ],
      },
    ],
  },
];

export const vendorById = (id: string) => vendors.find((v) => v.id === id);

export function findItem(vendor: Vendor, itemId: string) {
  for (const section of vendor.menu) {
    const item = section.items.find((i) => i.id === itemId);
    if (item) return item;
  }
  return undefined;
}

export function prepLabel(v: Vendor) {
  const [a, b] = v.prepMins;
  if (a >= 1440) return `${a / 1440}–${b / 1440} days`;
  return `${a}–${b} min`;
}
