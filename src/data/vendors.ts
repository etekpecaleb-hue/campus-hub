import type { GradientName } from '@/theme/tokens';

import { photos } from './photos';

/**
 * The campus mall. Departments each have shared shelves; every store section sits on one shelf,
 * which is how a store's products appear in the market. Menu departments (food, drinks, beauty,
 * services) are chosen store-first; shelf departments (goods) are compared product-first.
 */
export type CategoryId = 'food' | 'drinks' | 'phones' | 'electronics' | 'groceries' | 'fashion' | 'books' | 'beauty' | 'services';

export type Shelf = { id: string; label: string };

export type Category = {
  id: CategoryId;
  /** Short label for chips and tiles. */
  label: string;
  /** Full department name for headings. */
  title: string;
  emoji: string;
  gradient: GradientName;
  kind: 'menu' | 'shelf';
  shelves: Shelf[];
};

const shelves = (dept: CategoryId, list: [string, string][]): Shelf[] => list.map(([id, label]) => ({ id: `${dept}.${id}`, label }));

export const categories: Category[] = [
  { id: 'food', label: 'Food', title: 'Food', emoji: '🍛', gradient: 'ember', kind: 'menu', shelves: shelves('food', [['rice', 'Rice dishes'], ['swallow', 'Swallow & soups'], ['grills', 'Grills & suya'], ['snacks', 'Snacks & pastries'], ['sides', 'Sides & extras']]) },
  { id: 'drinks', label: 'Drinks', title: 'Drinks', emoji: '🥤', gradient: 'coral', kind: 'menu', shelves: shelves('drinks', [['smoothies', 'Smoothies & juice'], ['soft', 'Soft drinks & water'], ['coffee', 'Coffee & treats']]) },
  { id: 'phones', label: 'Phones', title: 'Phones & accessories', emoji: '📱', gradient: 'night', kind: 'shelf', shelves: shelves('phones', [['smartphones', 'Smartphones'], ['chargers', 'Chargers & cables'], ['audio', 'Earbuds & headphones'], ['powerbanks', 'Power banks'], ['cases', 'Cases & protectors']]) },
  { id: 'electronics', label: 'Electronics', title: 'Electronics & appliances', emoji: '🔌', gradient: 'dusk', kind: 'shelf', shelves: shelves('electronics', [['cooling', 'Fans & cooling'], ['cooking', 'Cooking'], ['power', 'Lighting & power'], ['computing', 'Laptops & computing'], ['speakers', 'Speakers']]) },
  { id: 'groceries', label: 'Groceries', title: 'Groceries & provisions', emoji: '🛒', gradient: 'gold', kind: 'shelf', shelves: shelves('groceries', [['provisions', 'Provisions'], ['breakfast', 'Breakfast'], ['toiletries', 'Toiletries & cleaning']]) },
  { id: 'fashion', label: 'Fashion', title: 'Fashion', emoji: '👟', gradient: 'blaze', kind: 'shelf', shelves: shelves('fashion', [['clothing', 'Clothing'], ['shoes', 'Shoes'], ['bags', 'Bags']]) },
  { id: 'books', label: 'Books', title: 'Books & stationery', emoji: '📚', gradient: 'magma', kind: 'shelf', shelves: shelves('books', [['textbooks', 'Textbooks & past questions'], ['stationery', 'Stationery'], ['lab', 'Lab & studio gear']]) },
  { id: 'beauty', label: 'Beauty', title: 'Hair & beauty', emoji: '💅🏾', gradient: 'raspberry', kind: 'menu', shelves: shelves('beauty', [['hair', 'Hair'], ['nails', 'Nails']]) },
  { id: 'services', label: 'Services', title: 'Printing, laundry & more', emoji: '🧺', gradient: 'coral', kind: 'menu', shelves: shelves('services', [['printing', 'Printing & binding'], ['laundry', 'Laundry']]) },
];

export type Condition = 'new' | 'uk-used' | 'used';
export const CONDITION_LABEL: Record<Condition, string> = { new: 'New', 'uk-used': 'UK-used', used: 'Used' };

export type MenuItem = {
  id: string;
  name: string;
  desc?: string;
  price: number;
  emoji: string;
  popular?: boolean;
  soldOut?: boolean;
  /** Product photos (photo ids), cover first. Cooked food and services use the emoji tile. */
  photos?: string[];
  /** Price before a discount, shown struck through. */
  oldPrice?: number;
  brand?: string;
  /** Goods only. "UK-used" is how Nigerian shoppers say imported and fairly used. */
  condition?: Condition;
  /** Units left; 0 sells out. Undefined means not counted (cooked food, services). */
  stock?: number;
  specs?: [string, string][];
};

/** A store's own section (its title, its order), placed on one of the shared shelves. */
export type MenuSection = { title: string; shelf: string; items: MenuItem[] };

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
  /** The store switched on "busy" (longer waits); live mode only, from the database. */
  busy?: boolean;
  verified: boolean;
  menu: MenuSection[];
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
        shelf: 'food.rice',
        items: [
          { id: 'ib-jollof', name: 'Jollof Rice & Chicken', desc: 'Smoky party jollof, fried chicken, coleslaw', price: 2500, emoji: '🍛', popular: true },
          { id: 'ib-fried', name: 'Fried Rice & Turkey', desc: 'Veggie fried rice with peppered turkey', price: 3200, emoji: '🍗' },
          { id: 'ib-ofada', name: 'Ofada Rice & Ayamase', desc: 'Local rice, green pepper stew, assorted', price: 2800, emoji: '🌶️', popular: true },
        ],
      },
      {
        title: 'Swallow',
        shelf: 'food.swallow',
        items: [
          { id: 'ib-amala', name: 'Amala, Ewedu & Gbegiri', desc: 'With beef and stew', price: 1800, emoji: '🥣', popular: true },
          { id: 'ib-poundo', name: 'Pounded Yam & Egusi', desc: 'With goat meat', price: 2400, emoji: '🍲' },
          { id: 'ib-eba', name: 'Eba & Okra Soup', desc: 'With fish', price: 1600, emoji: '🥘', soldOut: true },
        ],
      },
      {
        title: 'Extras',
        shelf: 'food.sides',
        items: [
          { id: 'ib-dodo', name: 'Dodo (Fried Plantain)', price: 500, emoji: '🍌' },
          { id: 'ib-moimoi', name: 'Moi Moi', price: 600, emoji: '🫔' },
          { id: 'ib-chicken', name: 'Extra Chicken', price: 1200, emoji: '🍗' },
        ],
      },
      {
        title: 'Drinks',
        shelf: 'drinks.soft',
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
        shelf: 'food.grills',
        items: [
          { id: 'gm-beef', name: 'Beef Suya', desc: 'Yaji-spiced, onions, tomatoes', price: 1500, emoji: '🍢', popular: true },
          { id: 'gm-chicken', name: 'Chicken Suya', price: 2000, emoji: '🍗' },
          { id: 'gm-ram', name: 'Ram Suya', price: 2500, emoji: '🔥' },
          { id: 'gm-kilishi', name: 'Kilishi Pack', price: 1800, emoji: '🥓' },
        ],
      },
      {
        title: 'Shawarma',
        shelf: 'food.grills',
        items: [
          { id: 'gm-shawarma', name: 'Beef Shawarma', desc: 'One sausage, extra cream', price: 3000, emoji: '🌯', popular: true },
          { id: 'gm-shawarma-2', name: 'Chicken Shawarma (2 sausages)', price: 3500, emoji: '🌯' },
        ],
      },
      {
        title: 'Sides',
        shelf: 'food.sides',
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
        shelf: 'drinks.smoothies',
        items: [
          { id: 'cb-mango', name: 'Mango Smoothie', price: 1800, emoji: '🥭', popular: true },
          { id: 'cb-berry', name: 'Berry Banana Blast', price: 2000, emoji: '🍓' },
          { id: 'cb-juice', name: 'Pineapple-Ginger Juice', price: 1200, emoji: '🍍' },
        ],
      },
      {
        title: 'Treats',
        shelf: 'drinks.coffee',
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
    placeId: 'hostel-b',
    location: 'Hostel B shops',
    isOpen: false,
    opensAt: '4:00 PM',
    verified: true,
    menu: [
      {
        title: 'Snacks',
        shelf: 'food.snacks',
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
    location: 'Near the RSU Road gate',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Provisions',
        shelf: 'groceries.provisions',
        items: [
          { id: 'fm-noodles', name: 'Instant Noodles (5 pack)', price: 2000, emoji: '🍜', popular: true, photos: [photos.noodles], stock: 40 },
          { id: 'fm-garri', name: 'Garri (paint bucket)', price: 4500, emoji: '🥣', stock: 12 },
          { id: 'fm-rice', name: 'Rice (5 kg)', price: 9500, oldPrice: 10500, emoji: '🍚', stock: 8 },
        ],
      },
      {
        title: 'Breakfast',
        shelf: 'groceries.breakfast',
        items: [
          { id: 'fm-bread', name: 'Agege Bread', price: 1200, emoji: '🍞', stock: 20 },
          { id: 'fm-eggs', name: 'Eggs (half crate)', price: 3000, emoji: '🥚', stock: 10 },
          { id: 'fm-milk', name: 'Powdered Milk (tin)', price: 1500, emoji: '🥛', stock: 18 },
          { id: 'fm-cereal', name: 'Cornflakes', price: 2800, emoji: '🥣', stock: 2 },
        ],
      },
      {
        title: 'Toiletries',
        shelf: 'groceries.toiletries',
        items: [
          { id: 'fm-paste', name: 'Toothpaste', price: 900, emoji: '🪥', stock: 30 },
          { id: 'fm-tissue', name: 'Tissue Roll', price: 400, emoji: '🧻', stock: 50 },
          { id: 'fm-soap', name: 'Detergent (500g)', price: 1000, emoji: '🧴', stock: 0 },
        ],
      },
    ],
  },
  {
    id: 'printpro',
    cover: photos.printer,
    name: 'PrintPro Hub',
    tagline: 'Printing, binding & project work',
    category: 'services',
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
        shelf: 'services.printing',
        items: [
          { id: 'pp-bw', name: 'B/W Printing (per page)', price: 50, emoji: '📄', popular: true },
          { id: 'pp-colour', name: 'Colour Printing (per page)', price: 200, emoji: '🎨' },
          { id: 'pp-copy', name: 'Photocopy (per page)', price: 30, emoji: '📑' },
        ],
      },
      {
        title: 'Finishing',
        shelf: 'services.printing',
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
    category: 'services',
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
        shelf: 'services.laundry',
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
    placeId: 'hostel-c',
    location: 'Hostel C, shop 3',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Hair',
        shelf: 'beauty.hair',
        items: [
          { id: 'gs-barb', name: 'Barbing (low cut)', price: 2000, emoji: '💈', popular: true },
          { id: 'gs-knotless', name: 'Knotless Braids (mid)', price: 15000, emoji: '💇🏾‍♀️' },
          { id: 'gs-wig', name: 'Wig Install', price: 8000, emoji: '👩🏾' },
        ],
      },
      {
        title: 'Nails',
        shelf: 'beauty.nails',
        items: [{ id: 'gs-mani', name: 'Manicure', price: 3000, emoji: '💅🏾' }],
      },
    ],
  },
  {
    id: 'gadget-corner',
    cover: photos.headphones,
    name: 'Gadget Corner',
    tagline: 'Phones, chargers, earbuds & power banks — new and UK-used',
    category: 'phones',
    emoji: '🎧',
    gradient: 'night',
    rating: 4.4,
    reviews: 190,
    prepMins: [5, 10],
    deliveryMins: 25,
    deliveryFee: 500,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'sports',
    location: 'By the sports field',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Smartphones',
        shelf: 'phones.smartphones',
        items: [
          {
            id: 'gc-iphone11',
            name: 'iPhone 11 · 64 GB',
            price: 330000,
            oldPrice: 360000,
            emoji: '📱',
            popular: true,
            photos: [photos.iphone11, photos.phonesPair],
            brand: 'Apple',
            condition: 'uk-used',
            stock: 2,
            desc: 'Clean UK-used unit, Face ID works, no scratches on the screen. Battery health 86%.',
            specs: [['Storage', '64 GB'], ['Battery health', '86%'], ['Network', 'Any SIM'], ['Warranty', '1 month shop warranty']],
          },
          {
            id: 'gc-iphone11pro',
            name: 'iPhone 11 Pro · 256 GB',
            price: 420000,
            emoji: '📱',
            photos: [photos.iphonePro],
            brand: 'Apple',
            condition: 'uk-used',
            stock: 1,
            desc: 'Triple camera, 256 GB. Small mark on the frame, screen is perfect.',
            specs: [['Storage', '256 GB'], ['Battery health', '83%'], ['Network', 'Any SIM'], ['Warranty', '1 month shop warranty']],
          },
          {
            id: 'gc-spark20',
            name: 'Tecno Spark 20 · 8 GB / 128 GB',
            price: 185000,
            emoji: '📱',
            popular: true,
            photos: [photos.androidPhone],
            brand: 'Tecno',
            condition: 'new',
            stock: 6,
            desc: 'Brand new in box with charger. Big 5,000 mAh battery for long lecture days.',
            specs: [['Storage', '128 GB'], ['RAM', '8 GB'], ['Battery', '5,000 mAh'], ['Warranty', '12 months']],
          },
          {
            id: 'gc-hot40i',
            name: 'Infinix Hot 40i · 4 GB / 128 GB',
            price: 158000,
            oldPrice: 168000,
            emoji: '📱',
            photos: [photos.androidSilver],
            brand: 'Infinix',
            condition: 'new',
            stock: 4,
            specs: [['Storage', '128 GB'], ['RAM', '4 GB'], ['Battery', '5,000 mAh'], ['Warranty', '12 months']],
          },
          {
            id: 'gc-a15',
            name: 'Samsung Galaxy A15 · 128 GB',
            price: 235000,
            emoji: '📱',
            photos: [photos.phonesPair],
            brand: 'Samsung',
            condition: 'new',
            stock: 3,
            specs: [['Storage', '128 GB'], ['RAM', '6 GB'], ['Battery', '5,000 mAh'], ['Warranty', '12 months']],
          },
        ],
      },
      {
        title: 'Chargers & cables',
        shelf: 'phones.chargers',
        items: [
          { id: 'gc-charger', name: 'Fast Charger (20W)', price: 6500, oldPrice: 8000, emoji: '🔌', popular: true, photos: [photos.phoneCharger], condition: 'new', stock: 15 },
          { id: 'gc-cable', name: 'USB-C Cable (1 m)', price: 2500, emoji: '🪢', photos: [photos.cable], condition: 'new', stock: 25 },
          { id: 'gc-lightning', name: 'Lightning Cable (iPhone)', price: 3000, emoji: '🪢', photos: [photos.cable], condition: 'new', stock: 12 },
        ],
      },
      {
        title: 'Earbuds & audio',
        shelf: 'phones.audio',
        items: [
          { id: 'gc-buds', name: 'Wireless Earbuds', price: 12000, emoji: '🎧', photos: [photos.earbuds], brand: 'Oraimo', condition: 'new', stock: 9 },
          { id: 'gc-airpods', name: 'AirPods (2nd gen)', price: 45000, emoji: '🎧', photos: [photos.airpods], brand: 'Apple', condition: 'uk-used', stock: 2 },
          { id: 'gc-headset', name: 'Over-ear Headphones', price: 18000, emoji: '🎧', photos: [photos.headset], condition: 'new', stock: 5 },
        ],
      },
      {
        title: 'Power banks',
        shelf: 'phones.powerbanks',
        items: [
          { id: 'gc-power', name: 'Power Bank 10,000 mAh', price: 15000, emoji: '🔋', popular: true, photos: [photos.powerBank], brand: 'Oraimo', condition: 'new', stock: 7 },
          { id: 'gc-power20', name: 'Power Bank 20,000 mAh', price: 24000, emoji: '🔋', photos: [photos.powerBankGreen], condition: 'new', stock: 4 },
        ],
      },
      {
        title: 'Cases & protectors',
        shelf: 'phones.cases',
        items: [
          { id: 'gc-case', name: 'Phone Case', price: 3000, emoji: '📱', photos: [photos.phoneCases], condition: 'new', stock: 30 },
          { id: 'gc-glass', name: 'Screen Protector (fitted)', price: 1500, emoji: '🛡️', desc: 'We fit it for you at the shop.', stock: 40 },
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
        title: 'Textbooks & past questions',
        shelf: 'books.textbooks',
        items: [
          { id: 'bw-pq', name: 'Past Questions Pack · CSC 300L', price: 1500, emoji: '📝', popular: true, stock: 25 },
          { id: 'bw-gst', name: 'GST 101 Textbook', price: 3500, emoji: '📗', stock: 14 },
        ],
      },
      {
        title: 'Stationery',
        shelf: 'books.stationery',
        items: [
          { id: 'bw-notes', name: 'A4 Notebooks (5)', price: 2500, emoji: '📓', stock: 30 },
          { id: 'bw-calc', name: 'Scientific Calculator', price: 9500, emoji: '🧮', photos: [photos.calculator], brand: 'Casio', condition: 'new', stock: 6, specs: [['Model', 'fx-991ES Plus'], ['Exams', 'Allowed in most faculties']] },
        ],
      },
      {
        title: 'Lab gear',
        shelf: 'books.lab',
        items: [{ id: 'bw-coat', name: 'Lab Coat', price: 6000, emoji: '🥼', stock: 9 }],
      },
    ],
  },
  {
    id: 'ampere',
    cover: photos.deskFan,
    name: 'Ampere Electronics',
    tagline: 'Fans, hot plates, lanterns & phone gear — for NEPA days',
    category: 'electronics',
    emoji: '🔌',
    gradient: 'dusk',
    rating: 4.6,
    reviews: 210,
    prepMins: [10, 15],
    deliveryMins: 30,
    deliveryFee: 600,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'gate',
    location: 'By the RSU Road gate, shop 4',
    isOpen: true,
    verified: true,
    promo: 'Free extension box with any fan this week',
    menu: [
      {
        title: 'Fans & cooling',
        shelf: 'electronics.cooling',
        items: [
          {
            id: 'am-fan16',
            name: 'Rechargeable Fan 16"',
            price: 48000,
            oldPrice: 55000,
            emoji: '🌀',
            popular: true,
            photos: [photos.deskFan],
            brand: 'Lontor',
            condition: 'new',
            stock: 5,
            desc: 'Runs 6–8 hours on battery when there’s no light. Charges from NEPA or a solar panel.',
            specs: [['Battery', '6–8 hours'], ['Size', '16 inch'], ['Charging', 'AC or solar'], ['Warranty', '6 months']],
          },
          { id: 'am-standfan', name: 'Standing Fan', price: 38000, emoji: '🌀', photos: [photos.whiteFan], condition: 'new', stock: 3, specs: [['Speeds', '3'], ['Warranty', '6 months']] },
          { id: 'am-minifan', name: 'USB Mini Fan', price: 6500, emoji: '🌀', photos: [photos.miniFan], condition: 'new', stock: 20, desc: 'Runs off a power bank or laptop — perfect for hot lecture halls.' },
        ],
      },
      {
        title: 'Cooking',
        shelf: 'electronics.cooking',
        items: [
          {
            id: 'am-hotplate',
            name: 'Induction Hot Plate',
            price: 32000,
            emoji: '🍳',
            photos: [photos.hotPlate],
            condition: 'new',
            stock: 4,
            desc: 'Single burner, auto shut-off. Check your hostel’s rules on cooking appliances before you buy.',
            specs: [['Power', '2000 W'], ['Safety', 'Auto shut-off'], ['Warranty', '6 months']],
          },
          { id: 'am-kettle', name: 'Electric Kettle 1.8 L', price: 15000, emoji: '🫖', popular: true, photos: [photos.kettle], condition: 'new', stock: 8, specs: [['Capacity', '1.8 L'], ['Body', 'Stainless steel']] },
        ],
      },
      {
        title: 'Lighting & power',
        shelf: 'electronics.power',
        items: [
          { id: 'am-lantern', name: 'Rechargeable Lantern', price: 9500, emoji: '🏮', photos: [photos.lantern], condition: 'new', stock: 12, desc: 'Bright enough to read by for 10 hours.' },
          { id: 'am-strip', name: 'Extension Box · 4-way surge', price: 7500, emoji: '🔌', photos: [photos.powerStrip], condition: 'new', stock: 15, desc: 'Surge protection for when the light comes back with a bang.' },
        ],
      },
      {
        title: 'Speakers & laptops',
        shelf: 'electronics.speakers',
        items: [{ id: 'am-speaker', name: 'Bluetooth Speaker', price: 22000, emoji: '🔊', photos: [photos.speaker], brand: 'JBL', condition: 'uk-used', stock: 3 }],
      },
      {
        title: 'Laptops',
        shelf: 'electronics.computing',
        items: [
          {
            id: 'am-macbook',
            name: 'MacBook Air 2017 · 128 GB',
            price: 310000,
            emoji: '💻',
            photos: [photos.laptop],
            brand: 'Apple',
            condition: 'uk-used',
            stock: 1,
            specs: [['Storage', '128 GB SSD'], ['RAM', '8 GB'], ['Battery', '4–5 hours'], ['Warranty', '1 month shop warranty']],
          },
        ],
      },
      {
        title: 'Phone gear',
        shelf: 'phones.powerbanks',
        items: [{ id: 'am-power27', name: 'Power Bank 27,000 mAh', price: 32000, emoji: '🔋', photos: [photos.powerBank], brand: 'Oraimo', condition: 'new', stock: 6 }],
      },
    ],
  },
  {
    id: 'thrift-lane',
    cover: photos.denimJacket,
    name: 'Thrift Lane',
    tagline: 'Thrift & new fits, sneakers and bags',
    category: 'fashion',
    emoji: '👟',
    gradient: 'blaze',
    rating: 4.7,
    reviews: 150,
    prepMins: [5, 10],
    deliveryMins: 25,
    deliveryFee: 500,
    fulfillment: ['pickup', 'delivery'],
    placeId: 'library',
    location: 'Behind the Library',
    isOpen: true,
    verified: true,
    menu: [
      {
        title: 'Clothing',
        shelf: 'fashion.clothing',
        items: [
          { id: 'tl-denim', name: 'Denim Jacket (thrift)', price: 9000, emoji: '🧥', popular: true, photos: [photos.denimJacket], condition: 'uk-used', stock: 3, specs: [['Sizes', 'M, L'], ['Fabric', 'Denim']] },
          { id: 'tl-tee-white', name: 'Plain Tee · White', price: 3500, emoji: '👕', photos: [photos.teeWhite], condition: 'new', stock: 20, specs: [['Sizes', 'S – XXL']] },
          { id: 'tl-tee-black', name: 'Plain Tee · Black', price: 3500, emoji: '👕', photos: [photos.teeBlack], condition: 'new', stock: 18, specs: [['Sizes', 'S – XXL']] },
        ],
      },
      {
        title: 'Sneakers',
        shelf: 'fashion.shoes',
        items: [
          { id: 'tl-canvas', name: 'Canvas Sneakers', price: 12000, emoji: '👟', photos: [photos.sneakersCanvas], condition: 'new', stock: 6, specs: [['Sizes', '40 – 45']] },
          { id: 'tl-nike', name: 'Nike Sneakers (thrift)', price: 22000, oldPrice: 26000, emoji: '👟', photos: [photos.sneakersRed], brand: 'Nike', condition: 'uk-used', stock: 1, specs: [['Size', '43'], ['Condition', 'Worn twice']] },
        ],
      },
      {
        title: 'Bags',
        shelf: 'fashion.bags',
        items: [{ id: 'tl-backpack', name: 'Laptop Backpack', price: 14000, emoji: '🎒', photos: [photos.backpack], condition: 'new', stock: 7, specs: [['Fits', 'Laptops up to 15.6"']] }],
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

export const categoryById = (id: CategoryId) => categories.find((c) => c.id === id) ?? categories[0];

/** The department and shelf behind a shelf id like "phones.chargers". */
export function shelfById(id: string) {
  const dept = categories.find((c) => id.startsWith(`${c.id}.`)) ?? categories[0];
  return { dept, shelf: dept.shelves.find((s) => s.id === id) ?? dept.shelves[0] };
}

export const isSoldOut = (item: MenuItem) => !!item.soldOut || item.stock === 0;

/** Everything on sale, from every store's shelves — what the market is built from. */
export type Product = { item: MenuItem; vendor: Vendor; section: MenuSection; dept: Category; shelf: Shelf };

export const products: Product[] = vendors.flatMap((vendor) =>
  vendor.menu.flatMap((section) => {
    const { dept, shelf } = shelfById(section.shelf);
    return section.items.map((item) => ({ item, vendor, section, dept, shelf }));
  }),
);

export const productById = (id: string) => products.find((p) => p.item.id === id);

/** Departments a store sells in, in the market's order. */
export const storeDepartments = (vendor: Vendor) => categories.filter((c) => vendor.menu.some((m) => m.shelf.startsWith(`${c.id}.`)));
