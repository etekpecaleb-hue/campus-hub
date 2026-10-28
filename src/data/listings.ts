import type { GradientName } from '@/theme/tokens';

import { photos } from './photos';

export type ListingCategory = 'Gadgets' | 'Books' | 'Hostel' | 'Fashion' | 'Services' | 'Other';
export type Condition = 'New' | 'Like new' | 'Good' | 'Fair';

export const LISTING_CATEGORIES: { key: ListingCategory; emoji: string }[] = [
  { key: 'Gadgets', emoji: '🎧' },
  { key: 'Books', emoji: '📚' },
  { key: 'Hostel', emoji: '🛏️' },
  { key: 'Fashion', emoji: '👟' },
  { key: 'Services', emoji: '💇🏾‍♀️' },
  { key: 'Other', emoji: '📦' },
];

export const CONDITIONS: Condition[] = ['New', 'Like new', 'Good', 'Fair'];

/** Where students meet to hand things over — public, busy, on campus. */
export const MEETUP_SPOTS = ['Amina Hall gate', 'Kuti Hall gate', 'Faculty of Science foyer', 'Library steps', 'Food Court', 'Sports Complex'];

/** Student-to-student listing. Sellers are verified students; money is held until handover. */
export type Listing = {
  id: string;
  sellerId: string;
  title: string;
  price: number;
  negotiable?: boolean;
  condition: Condition;
  category: ListingCategory;
  /** Up to four photos; listings without one show their emoji art. */
  photos: string[];
  emoji: string;
  gradient: GradientName;
  description: string;
  meetup: string;
  /** Device timestamp. */
  postedAt: number;
  views: number;
  saves: number;
  sold?: boolean;
};

const hr = 60 * 60 * 1000;
const now = Date.now();

export const seedListings: Listing[] = [
  {
    id: 'l-charger',
    sellerId: 'zainab',
    title: 'Laptop charger (65W) + wireless mouse',
    price: 12000,
    negotiable: true,
    condition: 'Like new',
    category: 'Gadgets',
    photos: [photos.charger],
    emoji: '🔌',
    gradient: 'peach',
    description: 'Barely used — I upgraded my laptop. Fits most HP and Dell (blue tip). Mouse has a fresh battery. Clearing out before exams.',
    meetup: 'Amina Hall gate',
    postedAt: now - 6 * hr,
    views: 214,
    saves: 18,
  },
  {
    id: 'l-textbook',
    sellerId: 'chidi',
    title: 'Data Structures & Algorithms textbook (6th ed.)',
    price: 6500,
    negotiable: true,
    condition: 'Good',
    category: 'Books',
    photos: [photos.books],
    emoji: '📘',
    gradient: 'dusk',
    description: 'The CSC 301 recommended text. Some highlighting in chapters 3–5 (the bits that come out in exams 😉). No missing pages.',
    meetup: 'Faculty of Science foyer',
    postedAt: now - 3 * hr,
    views: 96,
    saves: 11,
  },
  {
    id: 'l-headphones',
    sellerId: 'seyi',
    title: 'Over-ear studio headphones',
    price: 18000,
    condition: 'Like new',
    category: 'Gadgets',
    photos: [photos.headphones],
    emoji: '🎧',
    gradient: 'night',
    description: 'Closed-back, great for late-night reading in a noisy hostel and for music production. Comes with the 3.5mm and 6.3mm cables.',
    meetup: 'Library steps',
    postedAt: now - 26 * hr,
    views: 341,
    saves: 37,
  },
  {
    id: 'l-braids',
    sellerId: 'ngozi',
    title: 'Knotless braids — I come to your hostel',
    price: 8000,
    condition: 'New',
    category: 'Services',
    photos: [photos.braids],
    emoji: '💇🏾‍♀️',
    gradient: 'raspberry',
    description: 'Medium knotless from ₦8k, small from ₦12k. Extensions not included. Weekends and evenings after 5 PM.',
    meetup: 'Your hostel',
    postedAt: now - 30 * hr,
    views: 512,
    saves: 64,
  },
  {
    id: 'l-fan',
    sellerId: 'dayo',
    title: 'Rechargeable standing fan (6h battery)',
    price: 15000,
    negotiable: true,
    condition: 'Good',
    category: 'Hostel',
    photos: [],
    emoji: '🌀',
    gradient: 'gold',
    description: 'Saved my life during the last light-out week. Battery still holds about 6 hours on medium. Moving off campus, so it has to go.',
    meetup: 'Amina Hall gate',
    postedAt: now - 9 * hr,
    views: 188,
    saves: 29,
  },
  {
    id: 'l-calculator',
    sellerId: 'tunde',
    title: 'Casio fx-991ES Plus calculator',
    price: 9000,
    condition: 'Like new',
    category: 'Gadgets',
    photos: [],
    emoji: '🧮',
    gradient: 'flame',
    description: 'Exam-approved scientific calculator. Original, not a copy — you can check the serial number before you pay.',
    meetup: 'Sports Complex',
    postedAt: now - 2 * 24 * hr,
    views: 127,
    saves: 9,
  },
  {
    id: 'l-sneakers',
    sellerId: 'ada',
    title: 'White low-top sneakers, size 43',
    price: 22000,
    negotiable: true,
    condition: 'Like new',
    category: 'Fashion',
    photos: [],
    emoji: '👟',
    gradient: 'blush',
    description: 'Worn twice to rehearsals, wrong size for me. Cleaned and boxed.',
    meetup: 'Food Court',
    postedAt: now - 4 * 24 * hr,
    views: 260,
    saves: 21,
  },
];
