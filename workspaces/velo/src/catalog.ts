import type { BikeCategory } from './bike-category.ts';
import { veloText } from './text.ts';
import type {
  VeloBrand,
  VeloColour,
  VeloModel,
  VeloReview,
  VeloSupplier,
  VeloTestCard,
} from './types.ts';

/** The chain itself; the only logo that carries its name. */
export const veloChain: VeloBrand = { id: 'velo', name: 'Velo', country: 'NL' };

/**
 * The made-up bicycle brands, each with one category and its models named from one theme in one
 * language; approved by the user on 2026-11-18 and searched on the web for real bicycle brands.
 */
export const veloBrands: readonly VeloBrand[] = [
  {
    id: 'corvelli',
    name: 'Corvelli',
    country: 'IT',
    category: 'road',
    modelLanguage: 'it',
    modelTheme: 'birds',
  },
  {
    id: 'skarno',
    name: 'Skarnø',
    country: 'DK',
    category: 'city',
    modelLanguage: 'da',
    modelTheme: 'trees',
  },
  {
    id: 'tsubaro',
    name: 'Tsubaro',
    country: 'JP',
    category: 'folding',
    modelLanguage: 'ja',
    modelTheme: 'flowers',
  },
  {
    id: 'yelkovan',
    name: 'Yelkovan',
    country: 'TR',
    category: 'touring',
    modelLanguage: 'tr',
    modelTheme: 'trees',
  },
  {
    id: 'cordillo',
    name: 'Cordillo',
    country: 'CO',
    category: 'mountain',
    modelLanguage: 'es',
    modelTheme: 'fruits',
  },
  {
    id: 'volthra',
    name: 'Volthra',
    country: 'NL',
    category: 'e-bike',
    modelLanguage: 'nl',
    modelTheme: 'animals',
  },
  {
    id: 'grauvak',
    name: 'Grauvak',
    country: 'DE',
    category: 'gravel',
    modelLanguage: 'de',
    modelTheme: 'vegetables',
  },
  {
    id: 'pipkin',
    name: 'Pipkin',
    country: 'GB',
    category: 'kids',
    modelLanguage: 'en',
    modelTheme: 'flowers',
  },
];

/** The sizes of a category: frame sizes, or wheel sizes in inches for kids' bikes. */
const SIZES: Readonly<Record<BikeCategory, readonly string[]>> = {
  road: ['xs', 's', 'm', 'l', 'xl'],
  mountain: ['s', 'm', 'l', 'xl'],
  gravel: ['xs', 's', 'm', 'l', 'xl'],
  touring: ['s', 'm', 'l', 'xl'],
  city: ['s', 'm', 'l'],
  folding: ['one-size'],
  'e-bike': ['s', 'm', 'l'],
  kids: ['12', '16', '20', '24'],
};

/** A model of a brand: its names in the brand's language, its prices in euros. */
function models(
  brand: string,
  category: BikeCategory,
  lines: readonly (readonly [name: string, euros: number, batteryWh?: number])[],
): VeloModel[] {
  return lines.map(([name, euros, batteryWh]) => ({
    id: `${brand}-${veloText.ascii(name.replaceAll(' ', '.')).replaceAll('.', '-')}`,
    brand,
    name,
    category,
    year: 2026,
    price: { currency: 'EUR', amount: euros * 100 },
    sizes: SIZES[category],
    ...(batteryWh === undefined ? {} : { batteryWh }),
  }));
}

/** The made-up models, four per brand. */
export const veloModels: readonly VeloModel[] = [
  ...models('corvelli', 'road', [
    ['Rondine', 2499],
    ['Gheppio', 3899],
    ['Allodola', 5299],
    ['Martin Pescatore', 6899],
  ]),
  ...models('skarno', 'city', [
    ['Røn', 649],
    ['Birk', 799],
    ['Lind', 949],
    ['Eg', 1099],
  ]),
  ...models('tsubaro', 'folding', [
    ['Kiku', 899],
    ['Ume', 1199],
    ['Ajisai', 1499],
    ['Botan', 1899],
  ]),
  ...models('yelkovan', 'touring', [
    ['Çınar', 1399],
    ['Ardıç', 1699],
    ['Ihlamur', 1999],
    ['Meşe', 2499],
  ]),
  ...models('cordillo', 'mountain', [
    ['Chirimoya', 1299],
    ['Guanábana', 2199],
    ['Níspero', 3299],
    ['Pitahaya', 4799],
  ]),
  ...models('volthra', 'e-bike', [
    ['Reiger', 2299, 400],
    ['Ooievaar', 2899, 500],
    ['Eekhoorn', 3499, 625],
    ['Vos', 4299, 750],
  ]),
  ...models('grauvak', 'gravel', [
    ['Kürbis', 1599],
    ['Rettich', 2299],
    ['Fenchel', 3199],
    ['Pastinake', 4399],
  ]),
  ...models('pipkin', 'kids', [
    ['Bluebell', 219],
    ['Primrose', 279],
    ['Snowdrop', 349],
    ['Marigold', 429],
  ]),
];

/**
 * The made-up parts suppliers, with the legal form of their country; approved by the user on
 * 2026-11-18 and searched on the web for real companies.
 * @see RFC 2606
 * @see ISO 13616
 */
export const veloSuppliers: readonly VeloSupplier[] = [
  {
    id: 'zincirli-parca',
    name: 'Zincirli Parça A.Ş.',
    legalForm: 'A.Ş.',
    country: 'TR',
    city: 'istanbul',
    supplies: ['chains', 'cassettes'],
    email: 'orders@zincirli-parca.example',
    iban: veloText.iban('TR', 1001),
  },
  {
    id: 'spaakhuis',
    name: 'Spaakhuis B.V.',
    legalForm: 'B.V.',
    country: 'NL',
    city: 'amsterdam',
    supplies: ['city bike parts', 'locks', 'lights'],
    email: 'orders@spaakhuis.example',
    iban: veloText.iban('NL', 1002),
  },
  {
    id: 'kettenwerk-breisgau',
    name: 'Kettenwerk Breisgau GmbH',
    legalForm: 'GmbH',
    country: 'DE',
    city: 'freiburg',
    supplies: ['derailleurs', 'brakes'],
    email: 'orders@kettenwerk-breisgau.example',
    iban: veloText.iban('DE', 1003),
  },
  {
    id: 'pedalaria',
    name: 'Pedalaria Ltda.',
    legalForm: 'Ltda.',
    country: 'BR',
    city: 'sao-paulo',
    supplies: ['pedals', 'saddles'],
    email: 'orders@pedalaria.example',
  },
  {
    id: 'longcloud-rims',
    name: 'Longcloud Rims Ltd',
    legalForm: 'Ltd',
    country: 'NZ',
    city: 'auckland',
    supplies: ['rims', 'spokes'],
    email: 'orders@longcloud-rims.example',
  },
];

/** The colours of the bikes, named in the languages of the cities. */
export const veloColours: readonly VeloColour[] = [
  {
    id: 'red',
    hex: '#c8102e',
    names: {
      tr: 'Kırmızı',
      nl: 'Rood',
      da: 'Rød',
      pl: 'Czerwony',
      de: 'Rot',
      fr: 'Rouge',
      pt: 'Vermelho',
      es: 'Rojo',
      en: 'Red',
      ar: 'أحمر',
      ja: '赤',
      ko: '빨간색',
      is: 'Rauður',
    },
  },
  {
    id: 'blue',
    hex: '#1d5f86',
    names: {
      tr: 'Mavi',
      nl: 'Blauw',
      da: 'Blå',
      pl: 'Niebieski',
      de: 'Blau',
      fr: 'Bleu',
      pt: 'Azul',
      es: 'Azul',
      en: 'Blue',
      ar: 'أزرق',
      ja: '青',
      ko: '파란색',
      is: 'Blár',
    },
  },
  {
    id: 'green',
    hex: '#1f5b3a',
    names: {
      tr: 'Yeşil',
      nl: 'Groen',
      da: 'Grøn',
      pl: 'Zielony',
      de: 'Grün',
      fr: 'Vert',
      pt: 'Verde',
      es: 'Verde',
      en: 'Green',
      ar: 'أخضر',
      ja: '緑',
      ko: '초록색',
      is: 'Grænn',
    },
  },
  {
    id: 'black',
    hex: '#1a1a1a',
    names: {
      tr: 'Siyah',
      nl: 'Zwart',
      da: 'Sort',
      pl: 'Czarny',
      de: 'Schwarz',
      fr: 'Noir',
      pt: 'Preto',
      es: 'Negro',
      en: 'Black',
      ar: 'أسود',
      ja: '黒',
      ko: '검은색',
      is: 'Svartur',
    },
  },
  {
    id: 'white',
    hex: '#f5f5f5',
    names: {
      tr: 'Beyaz',
      nl: 'Wit',
      da: 'Hvid',
      pl: 'Biały',
      de: 'Weiß',
      fr: 'Blanc',
      pt: 'Branco',
      es: 'Blanco',
      en: 'White',
      ar: 'أبيض',
      ja: '白',
      ko: '흰색',
      is: 'Hvítur',
    },
  },
  {
    id: 'yellow',
    hex: '#f7d117',
    names: {
      tr: 'Sarı',
      nl: 'Geel',
      da: 'Gul',
      pl: 'Żółty',
      de: 'Gelb',
      fr: 'Jaune',
      pt: 'Amarelo',
      es: 'Amarillo',
      en: 'Yellow',
      ar: 'أصفر',
      ja: '黄色',
      ko: '노란색',
      is: 'Gulur',
    },
  },
  {
    id: 'orange',
    hex: '#e8662a',
    names: {
      tr: 'Turuncu',
      nl: 'Oranje',
      da: 'Orange',
      pl: 'Pomarańczowy',
      de: 'Orange',
      fr: 'Orange',
      pt: 'Laranja',
      es: 'Naranja',
      en: 'Orange',
      ar: 'برتقالي',
      ja: 'オレンジ',
      ko: '주황색',
      is: 'Appelsínugulur',
    },
  },
  {
    id: 'grey',
    hex: '#8a8d91',
    names: {
      tr: 'Gri',
      nl: 'Grijs',
      da: 'Grå',
      pl: 'Szary',
      de: 'Grau',
      fr: 'Gris',
      pt: 'Cinza',
      es: 'Gris',
      en: 'Grey',
      ar: 'رمادي',
      ja: '灰色',
      ko: '회색',
      is: 'Grár',
    },
  },
];

/** Short reviews in the languages of the people who wrote them. */
export const veloReviews: readonly VeloReview[] = [
  {
    id: 'review-1',
    model: 'yelkovan-cinar',
    author: 'defne-yildirim',
    language: 'tr',
    rating: 5,
    text: 'Kadro çok hafif, yokuşlarda bile rahat. Servis ekibi de çok ilgiliydi.',
  },
  {
    id: 'review-2',
    model: 'skarno-birk',
    author: 'lars-ostergaard',
    language: 'da',
    rating: 5,
    text: 'Cyklen er let og nem at styre. Perfekt til byen.',
  },
  {
    id: 'review-3',
    model: 'grauvak-fenchel',
    author: 'jurgen-weissenborn',
    language: 'de',
    rating: 4,
    text: 'Leicht, schnell und gut verarbeitet. Die Bremsen könnten etwas stärker sein.',
  },
  {
    id: 'review-4',
    model: 'volthra-ooievaar',
    author: 'oksana-kovalenko',
    language: 'nl',
    rating: 4,
    text: 'Fijne fiets voor de stad. De accu houdt het de hele week vol.',
  },
  {
    id: 'review-5',
    model: 'cordillo-nispero',
    author: 'zofia-wojcik',
    language: 'pl',
    rating: 5,
    text: 'Rower jest lekki i wygodny. Polecam na dłuższe trasy.',
  },
  {
    id: 'review-6',
    model: 'volthra-vos',
    author: 'joaquin-etxeberria',
    language: 'fr',
    rating: 5,
    text: 'Très bon vélo pour la ville. La batterie tient toute la semaine.',
  },
  {
    id: 'review-7',
    model: 'skarno-lind',
    author: 'joao-goncalves',
    language: 'pt',
    rating: 4,
    text: 'Bicicleta excelente para a cidade. A entrega foi rápida.',
  },
  {
    id: 'review-8',
    model: 'cordillo-pitahaya',
    author: 'valentina-ospina',
    language: 'es',
    rating: 5,
    text: 'Muy buena para la montaña. La suspensión responde muy bien.',
  },
  {
    id: 'review-9',
    model: 'tsubaro-ume',
    author: 'yuki-tanaka',
    language: 'ja',
    rating: 5,
    text: 'とても軽くて、通勤に便利です。',
  },
  {
    id: 'review-10',
    model: 'tsubaro-kiku',
    author: 'seoyeon-park',
    language: 'ko',
    rating: 4,
    text: '가볍고 튼튼해서 출퇴근에 좋아요.',
  },
  {
    id: 'review-11',
    model: 'corvelli-gheppio',
    author: 'olafur-sigurdsson',
    language: 'is',
    rating: 5,
    text: 'Frábært hjól, létt og þægilegt.',
  },
  {
    id: 'review-12',
    model: 'yelkovan-mese',
    author: 'layla-benali',
    language: 'ar',
    rating: 4,
    text: 'دراجة ممتازة وخفيفة. أنصح بها.',
  },
  {
    id: 'review-13',
    model: 'pipkin-primrose',
    author: 'siobhan-osullivan',
    language: 'en',
    rating: 5,
    text: 'My daughter loves it. Light enough for her to carry up the stairs.',
  },
];

/** Card numbers for payment tests: only the test numbers Stripe publishes. */
export const veloTestCards: readonly VeloTestCard[] = [
  { provider: 'stripe', network: 'visa', number: '4242424242424242' },
  { provider: 'stripe', network: 'mastercard', number: '5555555555554444' },
  { provider: 'stripe', network: 'amex', number: '378282246310005' },
];
