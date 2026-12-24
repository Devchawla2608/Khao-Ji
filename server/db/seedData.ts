import { APP_CONFIG } from '../config.ts';

export interface DemoCustomizationOption {
  label: string;
  priceDelta: number;
  isVeg: boolean;
}

export interface DemoCustomizationGroup {
  id: string;
  name: string;
  type: 'SINGLE' | 'MULTI';
  isRequired: boolean;
  maxSelect: number;
  options: DemoCustomizationOption[];
}

export interface DemoMenuItem {
  id: string;
  restaurantId: string;
  categoryName: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  discountedPrice?: number;
  isVeg: boolean;
  isBestseller: boolean;
  isAvailable: boolean;
  spiceLevel: 'Mild' | 'Medium' | 'Spicy' | 'None';
  prepTimeMins: number;
  rating: number;
  ratingCount: number;
  customizations: DemoCustomizationGroup[];
}

export interface DemoRestaurant {
  id: string;
  slug: string;
  name: string;
  description: string;
  coverImage: string;
  gallery: string[];
  cuisines: string[];
  category: 'Restaurant' | 'Cloud Kitchen' | 'Cafe' | 'Bakery' | 'Street Food';
  isPureVeg: boolean;
  hasVeg: boolean;
  hasNonVeg: boolean;
  averageCostForTwo: number;
  priceRange: 1 | 2 | 3 | 4;
  rating: number;
  reviewCount: number;
  avgPrepTimeMins: number;
  deliveryRadiusKm: number;
  deliveryFee: number;
  packagingFee: number;
  minOrderAmount: number;
  contactPhone: string;
  address: {
    line1: string;
    landmark: string;
    city: string;
    state: string;
    pincode: string;
  };
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  isOpen: boolean;
  isApproved: boolean;
  isBanned?: boolean;
  banReason?: string;
  commissionPercent?: number;
  isFeatured: boolean;
  isNewlyLaunched: boolean;
  isDemo: boolean;
  offerBanner: string;
  operatingHours: string;
  ownerUserId?: string;
}

export interface DemoCoupon {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_DELIVERY';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number;
  firstOrderOnly: boolean;
  adminOnly?: boolean;
  waiveAllFees?: boolean;
  restaurantId?: string;
  validUntil: string;
  isActive: boolean;
}

const { lat, lng } = APP_CONFIG.defaultCenter;
const city = APP_CONFIG.cityName;
const state = APP_CONFIG.stateName;

// Generated visual assets saved in /src/assets/images/
const IMG_HERO = '/src/assets/images/hero_indian_feast_1798108474693.jpg';
const IMG_BIRYANI = '/src/assets/images/dish_dum_biryani_1798108475527.jpg';
const IMG_NORTH = '/src/assets/images/dish_north_indian_thali_1798108475986.jpg';
const IMG_DOSA = '/src/assets/images/dish_south_indian_dosa_1798108476726.jpg';
const IMG_CHAAT = '/src/assets/images/dish_street_chaat_1798108476139.jpg';
const IMG_CAFE = '/src/assets/images/dish_cafe_bakery_1798108475991.jpg';

// Clearly labelled DEMO records (no real-world business names, ratings, or addresses invented)
export const DEMO_RESTAURANTS: DemoRestaurant[] = [
  {
    id: 'demo-rest-01',
    slug: 'demo-tandoor-handi-kitchen',
    name: 'Tandoor & Handi Kitchen (Demo)',
    description:
      'Sample North Indian kitchen listing showcasing slow-simmered gravies, charcoal-fired breads, and homestyle thalis. Replace via Admin onboarding.',
    coverImage: IMG_NORTH,
    gallery: [IMG_NORTH, IMG_HERO],
    cuisines: ['North Indian', 'Mughlai', 'Breads'],
    category: 'Restaurant',
    isPureVeg: true,
    hasVeg: true,
    hasNonVeg: false,
    averageCostForTwo: 480,
    priceRange: 2,
    rating: 4.5,
    reviewCount: 0,
    avgPrepTimeMins: 26,
    deliveryRadiusKm: 7,
    deliveryFee: 29,
    packagingFee: 20,
    minOrderAmount: 149,
    contactPhone: 'Sample listing — no phone',
    address: {
      line1: 'Demo Zone A, Central Sector',
      landmark: 'Sample location marker',
      city,
      state,
      pincode: '302001',
    },
    location: { type: 'Point', coordinates: [lng + 0.008, lat + 0.006] },
    isOpen: true,
    isApproved: true,
    isFeatured: true,
    isNewlyLaunched: false,
    isDemo: true,
    offerBanner: '20% off above ₹299 with KATORA20',
    operatingHours: '11:00 AM – 11:00 PM IST',
  },
  {
    id: 'demo-rest-02',
    slug: 'demo-saffron-dum-house',
    name: 'Saffron Dum House (Demo)',
    description:
      'Sample biryani & kebab cloud kitchen listing demonstrating portion options, spice levels, and add-on customizations.',
    coverImage: IMG_BIRYANI,
    gallery: [IMG_BIRYANI, IMG_HERO],
    cuisines: ['Biryani', 'Hyderabadi', 'Kebabs'],
    category: 'Cloud Kitchen',
    isPureVeg: false,
    hasVeg: true,
    hasNonVeg: true,
    averageCostForTwo: 540,
    priceRange: 2,
    rating: 4.6,
    reviewCount: 0,
    avgPrepTimeMins: 32,
    deliveryRadiusKm: 8,
    deliveryFee: 35,
    packagingFee: 25,
    minOrderAmount: 199,
    contactPhone: 'Sample listing — no phone',
    address: {
      line1: 'Demo Zone B, East Market',
      landmark: 'Sample location marker',
      city,
      state,
      pincode: '302002',
    },
    location: { type: 'Point', coordinates: [lng - 0.011, lat + 0.009] },
    isOpen: true,
    isApproved: true,
    isFeatured: true,
    isNewlyLaunched: false,
    isDemo: true,
    offerBanner: 'Free delivery above ₹499',
    operatingHours: '12:00 PM – 11:30 PM IST',
  },
  {
    id: 'demo-rest-03',
    slug: 'demo-dakshini-tiffin-room',
    name: 'Dakshini Tiffin Room (Demo)',
    description:
      'Sample South Indian tiffin room listing featuring crisp dosas, idlis, filter coffee, and fresh chutneys.',
    coverImage: IMG_DOSA,
    gallery: [IMG_DOSA, IMG_NORTH],
    cuisines: ['South Indian', 'Tiffin', 'Beverages'],
    category: 'Restaurant',
    isPureVeg: true,
    hasVeg: true,
    hasNonVeg: false,
    averageCostForTwo: 320,
    priceRange: 1,
    rating: 4.4,
    reviewCount: 0,
    avgPrepTimeMins: 20,
    deliveryRadiusKm: 6,
    deliveryFee: 25,
    packagingFee: 15,
    minOrderAmount: 99,
    contactPhone: 'Sample listing — no phone',
    address: {
      line1: 'Demo Zone C, West Boulevard',
      landmark: 'Sample location marker',
      city,
      state,
      pincode: '302003',
    },
    location: { type: 'Point', coordinates: [lng + 0.014, lat - 0.007] },
    isOpen: true,
    isApproved: true,
    isFeatured: true,
    isNewlyLaunched: true,
    isDemo: true,
    offerBanner: '₹75 off first order with FIRST75',
    operatingHours: '07:30 AM – 10:00 PM IST',
  },
  {
    id: 'demo-rest-04',
    slug: 'demo-chatora-gali-chaat',
    name: 'Chatora Gali Chaat (Demo)',
    description:
      'Sample local street-food vendor listing featuring papdi chaat, samosa bowls, kulhad chai, and evening snacks.',
    coverImage: IMG_CHAAT,
    gallery: [IMG_CHAAT, IMG_HERO],
    cuisines: ['Street Food', 'Chaat', 'Snacks'],
    category: 'Street Food',
    isPureVeg: true,
    hasVeg: true,
    hasNonVeg: false,
    averageCostForTwo: 220,
    priceRange: 1,
    rating: 4.3,
    reviewCount: 0,
    avgPrepTimeMins: 18,
    deliveryRadiusKm: 5,
    deliveryFee: 19,
    packagingFee: 10,
    minOrderAmount: 79,
    contactPhone: 'Sample listing — no phone',
    address: {
      line1: 'Demo Zone D, Old Town Square',
      landmark: 'Sample location marker',
      city,
      state,
      pincode: '302004',
    },
    location: { type: 'Point', coordinates: [lng - 0.006, lat - 0.012] },
    isOpen: true,
    isApproved: true,
    isFeatured: false,
    isNewlyLaunched: true,
    isDemo: true,
    offerBanner: 'Flat ₹40 off snacks with SNACK40',
    operatingHours: '04:00 PM – 10:30 PM IST',
  },
  {
    id: 'demo-rest-05',
    slug: 'demo-kora-bakehouse-cafe',
    name: 'Kora Bakehouse & Café (Demo)',
    description:
      'Sample neighbourhood café & bakery listing with toasted focaccia sandwiches, flaky viennoiserie, and iced cold brew.',
    coverImage: IMG_CAFE,
    gallery: [IMG_CAFE, IMG_DOSA],
    cuisines: ['Cafe', 'Bakery', 'Continental'],
    category: 'Cafe',
    isPureVeg: true,
    hasVeg: true,
    hasNonVeg: false,
    averageCostForTwo: 620,
    priceRange: 3,
    rating: 4.7,
    reviewCount: 0,
    avgPrepTimeMins: 24,
    deliveryRadiusKm: 6,
    deliveryFee: 35,
    packagingFee: 20,
    minOrderAmount: 199,
    contactPhone: 'Sample listing — no phone',
    address: {
      line1: 'Demo Zone E, Garden Road',
      landmark: 'Sample location marker',
      city,
      state,
      pincode: '302005',
    },
    location: { type: 'Point', coordinates: [lng + 0.004, lat + 0.015] },
    isOpen: true,
    isApproved: true,
    isFeatured: true,
    isNewlyLaunched: true,
    isDemo: true,
    offerBanner: 'Free delivery with FREEDEL',
    operatingHours: '09:00 AM – 10:30 PM IST',
  },
  {
    id: 'demo-rest-06',
    slug: 'demo-angithi-royal-kitchen',
    name: 'Angithi Royal Kitchen (Demo)',
    description:
      'Sample late-evening North Indian & grill listing demonstrating multi-item family combos and takeaway support.',
    coverImage: IMG_HERO,
    gallery: [IMG_HERO, IMG_BIRYANI],
    cuisines: ['North Indian', 'Tandoor', 'Chinese'],
    category: 'Restaurant',
    isPureVeg: false,
    hasVeg: true,
    hasNonVeg: true,
    averageCostForTwo: 720,
    priceRange: 3,
    rating: 4.2,
    reviewCount: 0,
    avgPrepTimeMins: 35,
    deliveryRadiusKm: 9,
    deliveryFee: 39,
    packagingFee: 25,
    minOrderAmount: 249,
    contactPhone: 'Sample listing — no phone',
    address: {
      line1: 'Demo Zone F, Ring Road',
      landmark: 'Sample location marker',
      city,
      state,
      pincode: '302006',
    },
    location: { type: 'Point', coordinates: [lng - 0.016, lat - 0.005] },
    isOpen: false,
    isApproved: true,
    isFeatured: false,
    isNewlyLaunched: false,
    isDemo: true,
    offerBanner: 'Opens at 6:00 PM IST',
    operatingHours: '06:00 PM – 12:00 AM IST',
  },
];

export const DEMO_MENU_ITEMS: DemoMenuItem[] = [
  // Tandoor & Handi Kitchen (demo-rest-01)
  {
    id: 'item-01',
    restaurantId: 'demo-rest-01',
    categoryName: 'Signature Curries',
    name: 'Paneer Butter Masala',
    description: 'Cottage cheese simmered in velvet tomato-cashew gravy finished with dried fenugreek and cream.',
    imageUrl: IMG_NORTH,
    price: 260,
    discountedPrice: 235,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Medium',
    prepTimeMins: 20,
    rating: 4.6,
    ratingCount: 0,
    customizations: [
      {
        id: 'c-portion-1',
        name: 'Portion Size',
        type: 'SINGLE',
        isRequired: true,
        maxSelect: 1,
        options: [
          { label: 'Regular (300 ml)', priceDelta: 0, isVeg: true },
          { label: 'Large (500 ml)', priceDelta: 110, isVeg: true },
        ],
      },
      {
        id: 'c-addon-1',
        name: 'Pair With',
        type: 'MULTI',
        isRequired: false,
        maxSelect: 3,
        options: [
          { label: 'Garlic Butter Naan', priceDelta: 65, isVeg: true },
          { label: 'Pickled Shallots', priceDelta: 20, isVeg: true },
          { label: 'Mint Coriander Chutney', priceDelta: 25, isVeg: true },
        ],
      },
    ],
  },
  {
    id: 'item-02',
    restaurantId: 'demo-rest-01',
    categoryName: 'Signature Curries',
    name: 'Slow-Simmered Dal Makhani',
    description: 'Whole black lentils cooked overnight over gentle coals with cultured butter and ginger juliennes.',
    imageUrl: IMG_NORTH,
    price: 240,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Mild',
    prepTimeMins: 15,
    rating: 4.7,
    ratingCount: 0,
    customizations: [
      {
        id: 'c-portion-2',
        name: 'Portion Size',
        type: 'SINGLE',
        isRequired: true,
        maxSelect: 1,
        options: [
          { label: 'Regular (300 ml)', priceDelta: 0, isVeg: true },
          { label: 'Family Bowl (600 ml)', priceDelta: 140, isVeg: true },
        ],
      },
    ],
  },
  {
    id: 'item-03',
    restaurantId: 'demo-rest-01',
    categoryName: 'Tandoor Breads',
    name: 'Blistered Garlic Naan',
    description: 'Hand-stretched flatbread baked inside a clay tandoor and brushed with roasted garlic butter.',
    imageUrl: IMG_HERO,
    price: 65,
    isVeg: true,
    isBestseller: false,
    isAvailable: true,
    spiceLevel: 'None',
    prepTimeMins: 10,
    rating: 4.5,
    ratingCount: 0,
    customizations: [],
  },
  {
    id: 'item-04',
    restaurantId: 'demo-rest-01',
    categoryName: 'Meal Bowls',
    name: 'Homestyle Paneer Thali Box',
    description: 'Paneer masala, dal makhani, jeera rice, two butter rotis, raita, and gulab jamun.',
    imageUrl: IMG_NORTH,
    price: 299,
    discountedPrice: 269,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Medium',
    prepTimeMins: 22,
    rating: 4.5,
    ratingCount: 0,
    customizations: [],
  },

  // Saffron Dum House (demo-rest-02)
  {
    id: 'item-05',
    restaurantId: 'demo-rest-02',
    categoryName: 'Dum Biryanis',
    name: 'Hyderabadi Chicken Dum Biryani',
    description: 'Aged basmati layered with spiced chicken, caramelized onions, saffron milk, and mint. Served with raita.',
    imageUrl: IMG_BIRYANI,
    price: 310,
    discountedPrice: 279,
    isVeg: false,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Spicy',
    prepTimeMins: 25,
    rating: 4.7,
    ratingCount: 0,
    customizations: [
      {
        id: 'c-portion-3',
        name: 'Pack Size',
        type: 'SINGLE',
        isRequired: true,
        maxSelect: 1,
        options: [
          { label: 'Single Handi (Serves 1)', priceDelta: 0, isVeg: false },
          { label: 'Duo Handi (Serves 2)', priceDelta: 220, isVeg: false },
        ],
      },
      {
        id: 'c-addon-2',
        name: 'Extras',
        type: 'MULTI',
        isRequired: false,
        maxSelect: 2,
        options: [
          { label: 'Extra Masala Egg', priceDelta: 30, isVeg: false },
          { label: 'Burhani Garlic Raita', priceDelta: 45, isVeg: true },
        ],
      },
    ],
  },
  {
    id: 'item-06',
    restaurantId: 'demo-rest-02',
    categoryName: 'Dum Biryanis',
    name: 'Subz Zafrani Dum Biryani',
    description: 'Seasonal vegetables, marinated paneer cubes, and fragrant long-grain basmati slow-sealed in a clay pot.',
    imageUrl: IMG_BIRYANI,
    price: 255,
    isVeg: true,
    isBestseller: false,
    isAvailable: true,
    spiceLevel: 'Medium',
    prepTimeMins: 22,
    rating: 4.4,
    ratingCount: 0,
    customizations: [],
  },
  {
    id: 'item-07',
    restaurantId: 'demo-rest-02',
    categoryName: 'Sides & Kebabs',
    name: 'Smoked Galouti Kebab Plate',
    description: 'Melt-in-mouth spiced veg or chicken patties served on saffron mini ulte tawe ka paratha.',
    imageUrl: IMG_HERO,
    price: 280,
    isVeg: false,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Medium',
    prepTimeMins: 20,
    rating: 4.6,
    ratingCount: 0,
    customizations: [],
  },

  // Dakshini Tiffin Room (demo-rest-03)
  {
    id: 'item-08',
    restaurantId: 'demo-rest-03',
    categoryName: 'Crisp Dosas',
    name: 'Mysore Ghee Masala Dosa',
    description: 'Fermented golden crepe laced with clarified butter, garlic chutney spread, and spiced potato mash.',
    imageUrl: IMG_DOSA,
    price: 165,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Medium',
    prepTimeMins: 14,
    rating: 4.6,
    ratingCount: 0,
    customizations: [
      {
        id: 'c-addon-3',
        name: 'Add-ons',
        type: 'MULTI',
        isRequired: false,
        maxSelect: 2,
        options: [
          { label: 'Extra Coconut Chutney', priceDelta: 25, isVeg: true },
          { label: 'Gunpowder Podi Sprinkle', priceDelta: 30, isVeg: true },
        ],
      },
    ],
  },
  {
    id: 'item-09',
    restaurantId: 'demo-rest-03',
    categoryName: 'Steamed Idli & Vada',
    name: 'Mini Button Idli Sambar Bowl',
    description: 'Twelve soft rice cakes steeped in hot drumstick sambar and finished with a ladle of ghee.',
    imageUrl: IMG_DOSA,
    price: 135,
    isVeg: true,
    isBestseller: false,
    isAvailable: true,
    spiceLevel: 'Mild',
    prepTimeMins: 12,
    rating: 4.4,
    ratingCount: 0,
    customizations: [],
  },
  {
    id: 'item-10',
    restaurantId: 'demo-rest-03',
    categoryName: 'Beverages',
    name: 'Brass-Filtered Degree Coffee',
    description: 'Traditional South Indian chicory-coffee decoction whisked with hot full-cream milk.',
    imageUrl: IMG_CAFE,
    price: 85,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'None',
    prepTimeMins: 6,
    rating: 4.7,
    ratingCount: 0,
    customizations: [],
  },

  // Chatora Gali Chaat (demo-rest-04)
  {
    id: 'item-11',
    restaurantId: 'demo-rest-04',
    categoryName: 'Chaat Bowls',
    name: 'Royal Dahi Papdi Chaat',
    description: 'Crisp wheat discs layered with chilled sweet curd, tamarind glaze, green chutney, pomegranate, and fine sev.',
    imageUrl: IMG_CHAAT,
    price: 110,
    discountedPrice: 95,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Medium',
    prepTimeMins: 10,
    rating: 4.5,
    ratingCount: 0,
    customizations: [
      {
        id: 'c-spice-1',
        name: 'Chutney Preference',
        type: 'SINGLE',
        isRequired: true,
        maxSelect: 1,
        options: [
          { label: 'Balanced Sweet & Tangy', priceDelta: 0, isVeg: true },
          { label: 'Extra Spicy Mint', priceDelta: 0, isVeg: true },
          { label: 'No Onion / Jain Style', priceDelta: 0, isVeg: true },
        ],
      },
    ],
  },
  {
    id: 'item-12',
    restaurantId: 'demo-rest-04',
    categoryName: 'Hot Chai & Snacks',
    name: 'Adrak Elaichi Masala Chai (Flask)',
    description: 'Freshly pounded ginger and green cardamom brewed slow. Serves 2–3 cups warm.',
    imageUrl: IMG_CHAAT,
    price: 99,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'None',
    prepTimeMins: 12,
    rating: 4.6,
    ratingCount: 0,
    customizations: [],
  },

  // Kora Bakehouse & Café (demo-rest-05)
  {
    id: 'item-13',
    restaurantId: 'demo-rest-05',
    categoryName: 'Artisan Sandwiches',
    name: 'Spiced Paneer Focaccia Melt',
    description: 'Herb-grilled paneer, sun-dried tomatoes, basil pesto, and arugula inside house-baked rosemary focaccia.',
    imageUrl: IMG_CAFE,
    price: 275,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Mild',
    prepTimeMins: 16,
    rating: 4.8,
    ratingCount: 0,
    customizations: [],
  },
  {
    id: 'item-14',
    restaurantId: 'demo-rest-05',
    categoryName: 'Cold Brew & Espresso',
    name: 'Iced Cardamom Cold Brew',
    description: '18-hour slow-steeped Indian single-origin coffee poured over ice with cardamom cream swirl.',
    imageUrl: IMG_CAFE,
    price: 210,
    isVeg: true,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'None',
    prepTimeMins: 6,
    rating: 4.7,
    ratingCount: 0,
    customizations: [
      {
        id: 'c-milk-1',
        name: 'Milk Option',
        type: 'SINGLE',
        isRequired: true,
        maxSelect: 1,
        options: [
          { label: 'Dairy Milk', priceDelta: 0, isVeg: true },
          { label: 'Oat Milk', priceDelta: 55, isVeg: true },
        ],
      },
    ],
  },
  {
    id: 'item-15',
    restaurantId: 'demo-rest-05',
    categoryName: 'Bakery',
    name: 'Roasted Pistachio Croissant',
    description: 'Twenty-seven flaky butter layers filled with velvety pistachio praline cream.',
    imageUrl: IMG_CAFE,
    price: 185,
    isVeg: true,
    isBestseller: false,
    isAvailable: true,
    spiceLevel: 'None',
    prepTimeMins: 5,
    rating: 4.6,
    ratingCount: 0,
    customizations: [],
  },

  // Angithi Royal Kitchen (demo-rest-06)
  {
    id: 'item-16',
    restaurantId: 'demo-rest-06',
    categoryName: 'Family Combos',
    name: 'Grand Evening Feast Box',
    description: 'Two signature curries, assorted tandoor bread basket, saffron pulao, raita, and dessert for four.',
    imageUrl: IMG_HERO,
    price: 899,
    discountedPrice: 799,
    isVeg: false,
    isBestseller: true,
    isAvailable: true,
    spiceLevel: 'Medium',
    prepTimeMins: 35,
    rating: 4.3,
    ratingCount: 0,
    customizations: [],
  },
];

export const DEMO_COUPONS: DemoCoupon[] = [
  {
    id: 'cpn-1',
    code: 'KATORA20',
    title: '20% off up to ₹120',
    description: 'Valid on orders of ₹299 or more across all participating kitchens.',
    discountType: 'PERCENTAGE',
    discountValue: 20,
    minOrderAmount: 299,
    maxDiscountAmount: 120,
    firstOrderOnly: false,
    validUntil: '2027-03-31T23:59:59.000Z',
    isActive: true,
  },
  {
    id: 'cpn-2',
    code: 'FIRST75',
    title: 'Flat ₹75 off your first order',
    description: 'New customers get ₹75 off on orders above ₹199.',
    discountType: 'FIXED',
    discountValue: 75,
    minOrderAmount: 199,
    maxDiscountAmount: 75,
    firstOrderOnly: true,
    validUntil: '2027-06-30T23:59:59.000Z',
    isActive: true,
  },
  {
    id: 'cpn-3',
    code: 'FREEDEL',
    title: 'Free delivery',
    description: 'Waives delivery charges on orders above ₹249.',
    discountType: 'FREE_DELIVERY',
    discountValue: 0,
    minOrderAmount: 249,
    maxDiscountAmount: 80,
    firstOrderOnly: false,
    validUntil: '2027-03-31T23:59:59.000Z',
    isActive: true,
  },
  {
    id: 'cpn-4',
    code: 'SNACK40',
    title: 'Flat ₹40 off quick bites',
    description: 'Applies on snack and chaat orders above ₹149.',
    discountType: 'FIXED',
    discountValue: 40,
    minOrderAmount: 149,
    maxDiscountAmount: 40,
    firstOrderOnly: false,
    validUntil: '2027-03-31T23:59:59.000Z',
    isActive: true,
  },
  {
    id: 'cpn-admin-100',
    code: 'ADMIN100',
    title: 'Admin Free Test Order (100% Off)',
    description: 'Super Admin exclusive coupon — waives item subtotal, delivery, packaging, platform fees, and GST so total is ₹0.',
    discountType: 'PERCENTAGE',
    discountValue: 100,
    minOrderAmount: 0,
    maxDiscountAmount: 0,
    firstOrderOnly: false,
    adminOnly: true,
    waiveAllFees: true,
    validUntil: '2035-12-31T23:59:59.000Z',
    isActive: true,
  },
];

export const POPULAR_CUISINES = [
  'North Indian',
  'Biryani',
  'South Indian',
  'Street Food',
  'Cafe',
  'Bakery',
  'Chaat',
  'Tandoor',
  'Kebabs',
  'Chinese',
];
