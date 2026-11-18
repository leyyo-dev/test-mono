import type { BikeCategory } from './bike-category.ts';

/** A text in several languages, by ISO 639-1 code (`{ tr: 'Kırmızı', en: 'Red' }`). */
export type VeloText = Readonly<Record<string, string>>;

/** An amount of money in the minor unit of its currency (`{ currency: 'EUR', amount: 249900 }`). */
export interface VeloMoney {
  /** The ISO 4217 code. */
  readonly currency: string;
  /** In the minor unit of the currency: cents for EUR, yen for JPY (no minor unit). */
  readonly amount: number;
}

/** A currency of a Velo city's country. */
export interface VeloCurrency {
  /** The ISO 4217 code (`TRY`, `JPY`). */
  readonly code: string;
  /** Digits after the decimal point: 2 for most, 0 for JPY, KRW and ISK. */
  readonly minorUnits: number;
  /** A made-up rate for the samples, never a market rate: units of it for one euro. */
  readonly perEuro: number;
}

/** A real city where Velo has a branch. */
export interface VeloCity {
  /** A kebab-case key (`sao-paulo`). */
  readonly id: string;
  /** The name in the city's own Latin spelling (`København`, `São Paulo`). */
  readonly name: string;
  /** The English name (`Copenhagen`). */
  readonly englishName: string;
  /** The name in the city's own script, where it is not Latin (`京都`, `مراكش`). */
  readonly nativeName?: string;
  /** The ISO 3166-1 alpha-2 code of its country, upper case. */
  readonly country: string;
  /** The IANA time zone (`Asia/Kathmandu`). */
  readonly timeZone: string;
  /** Its BCP 47 locales, the main one first (`fr-CA`, `en-CA`). */
  readonly locales: readonly string[];
  /** The ISO 4217 code of its currency. */
  readonly currency: string;
  /** What a test can check with it (a script, a time zone, a letter). */
  readonly tests: string;
}

/** A made-up person with a common real name. */
export interface VeloPerson {
  /** A kebab-case key (`defne-yildirim`). */
  readonly id: string;
  /** The given name (`Seo-yeon`). */
  readonly givenName: string;
  /** The family name; none for a person with one name (`Wulandari`). */
  readonly familyName?: string;
  /** The name in its own script, written as its language writes it (`박서연`). */
  readonly nativeName?: string;
  /** Whether the family name is written first (Japanese, Korean, Chinese, Vietnamese). */
  readonly isFamilyNameFirst: boolean;
  /** The ISO 639-1 code of the name's language. */
  readonly language: string;
  /** The id of the city the person lives in. */
  readonly city: string;
  /** Whether the person works for Velo; staff get `@velo.example` addresses. */
  readonly isStaff: boolean;
  /** The role at Velo, for staff. */
  readonly role?: 'branch-manager' | 'mechanic' | 'fleet-manager';
  /** An address on a reserved `.example` domain (RFC 2606). */
  readonly email: string;
  /** An E.164 number in a range kept for fiction; only where the country has one. */
  readonly phone?: string;
}

/** A made-up brand: the chain itself, a bicycle maker or a parts supplier. */
export interface VeloBrand {
  /** A kebab-case key, also the name of its logo file (`skarno` → `logos/skarno.svg`). */
  readonly id: string;
  /** The name (`Skarnø`). */
  readonly name: string;
  /** The ISO 3166-1 alpha-2 code of its home country, in the style of its name. */
  readonly country: string;
  /** What it makes; none for the chain and the suppliers. */
  readonly category?: BikeCategory;
  /** The language its model names are in (ISO 639-1). */
  readonly modelLanguage?: string;
  /** What its model names are (`trees`, `birds`). */
  readonly modelTheme?: string;
}

/** A made-up bicycle model of a brand. */
export interface VeloModel {
  /** `{brand}-{name}` in kebab-case ASCII (`yelkovan-cinar`). */
  readonly id: string;
  /** The id of its brand. */
  readonly brand: string;
  /** The name in its brand's language (`Çınar`). */
  readonly name: string;
  /** The category of its brand. */
  readonly category: BikeCategory;
  /** The model year. */
  readonly year: number;
  /** The list price in euros. */
  readonly price: VeloMoney;
  /** The frame sizes, or the wheel sizes in inches for kids' bikes. */
  readonly sizes: readonly string[];
  /** The battery of an e-bike in watt-hours. */
  readonly batteryWh?: number;
}

/** A made-up parts supplier with the legal form of its country. */
export interface VeloSupplier {
  /** A kebab-case key, also the name of its logo file. */
  readonly id: string;
  /** The name with its legal form (`Spaakhuis B.V.`). */
  readonly name: string;
  /** The legal form alone (`B.V.`). */
  readonly legalForm: string;
  /** The ISO 3166-1 alpha-2 code of its country. */
  readonly country: string;
  /** The id of the Velo city it sits in. */
  readonly city: string;
  /** What it sells. */
  readonly supplies: readonly string[];
  /** Its order address on a reserved `.example` domain. */
  readonly email: string;
  /** A made-up IBAN with valid check digits, where the country has IBANs. */
  readonly iban?: string;
}

/** A made-up street address in a real city. */
export interface VeloAddress {
  /** A made-up street in the style of the city, so no address is a real home. */
  readonly street: string;
  /** The house number. */
  readonly number: string;
  /** The postal code in the country's form. */
  readonly postalCode: string;
  /** The real district. */
  readonly district: string;
  /** The id of the city. */
  readonly city: string;
}

/** A Velo branch: one per city. */
export interface VeloBranch {
  /** `velo-{city}`. */
  readonly id: string;
  /** "Velo" and the district (`Velo Kadıköy`). */
  readonly name: string;
  /** The id of its city. */
  readonly city: string;
  /** Its made-up address. */
  readonly address: VeloAddress;
  /** The id of its manager, when one of the people is. */
  readonly manager?: string;
}

/** A colour of the bikes, named in the languages of the cities. */
export interface VeloColour {
  /** A kebab-case key (`red`). */
  readonly id: string;
  /** Its hexadecimal value. */
  readonly hex: string;
  /** Its name by language. */
  readonly names: VeloText;
}

/** A short review of a model. */
export interface VeloReview {
  /** A kebab-case key. */
  readonly id: string;
  /** The id of the model. */
  readonly model: string;
  /** The id of the person who wrote it. */
  readonly author: string;
  /** The ISO 639-1 code of its language. */
  readonly language: string;
  /** 1 to 5. */
  readonly rating: number;
  /** Two or three short sentences. */
  readonly text: string;
}

/** A card number for payment tests: only a provider's published test numbers. */
export interface VeloTestCard {
  /** The provider that publishes it. */
  readonly provider: 'stripe';
  /** The card network. */
  readonly network: 'visa' | 'mastercard' | 'amex';
  /** The number, digits only. */
  readonly number: string;
}

/** One bicycle of a model, with its frame number. */
export interface VeloBike {
  /** `bike-{sequence}`. */
  readonly id: string;
  /** The id of its model. */
  readonly model: string;
  /** `VL-{year}-{sequence}`, six digits. */
  readonly frameNumber: string;
  /** One of the model's sizes. */
  readonly size: string;
  /** The id of its colour. */
  readonly colour: string;
  /** Where it is. */
  readonly status: 'in-stock' | 'sold' | 'rented';
}

/** A line of an order. */
export interface VeloOrderLine {
  /** The id of the model. */
  readonly model: string;
  /** How many. */
  readonly quantity: number;
  /** The price of one, in the order's currency. */
  readonly unitPrice: VeloMoney;
}

/** An order of a customer at a branch. */
export interface VeloOrder {
  /** `order-{sequence}`. */
  readonly id: string;
  /** The id of the customer. */
  readonly customer: string;
  /** The id of the branch. */
  readonly branch: string;
  /** Its lines. */
  readonly lines: readonly VeloOrderLine[];
  /** The sum of the lines, in the branch's currency. */
  readonly total: VeloMoney;
  /** Where it is. */
  readonly status: 'open' | 'paid' | 'shipped' | 'cancelled';
  /** An ISO 8601 time in UTC. */
  readonly createdAt: string;
}

/** A repair in a branch's workshop. */
export interface VeloRepairTicket {
  /** `repair-{sequence}`. */
  readonly id: string;
  /** The id of the bike. */
  readonly bike: string;
  /** The id of the branch. */
  readonly branch: string;
  /** The id of the mechanic, one of the staff. */
  readonly mechanic: string;
  /** What is wrong, in English. */
  readonly issue: string;
  /** Where it is. */
  readonly status: 'open' | 'in-progress' | 'done';
}

/** A ride on a rental e-bike. */
export interface VeloRental {
  /** `rental-{sequence}`. */
  readonly id: string;
  /** The id of the e-bike model. */
  readonly model: string;
  /** The id of the customer. */
  readonly customer: string;
  /** The id of the branch whose dock it left. */
  readonly branch: string;
  /** An ISO 8601 time in UTC. */
  readonly startedAt: string;
  /** An ISO 8601 time in UTC, once returned. */
  readonly endedAt?: string;
  /** The battery level at the start, in percent. */
  readonly batteryPercent: number;
}
