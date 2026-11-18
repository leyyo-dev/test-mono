import { veloText } from './text.ts';
import type { VeloPerson } from './types.ts';

/** What a person's line gives; the id and the e-mail address follow from it. */
type PersonLine = Omit<VeloPerson, 'id' | 'email'>;

/** A person with the id and the address made from the name. */
function person(line: PersonLine): VeloPerson {
  const local = [line.givenName, line.familyName]
    .filter((p): p is string => p !== undefined)
    .map((p) => veloText.ascii(p.replaceAll(' ', '.')))
    .join('.');
  return {
    ...line,
    id: local.replaceAll('.', '-'),
    email: `${local}@${line.isStaff ? 'velo' : 'mail'}.example`,
  };
}

/**
 * The made-up people of Velo: common real names spread over languages, each for what it tests;
 * approved by the user on 2026-11-18. The addresses are on reserved `.example` domains; the phone
 * numbers only in the North American range kept for fiction (555-0100 to 555-0199).
 * @see RFC 2606
 * @see ITU-T E.164
 */
export const veloPeople: readonly VeloPerson[] = [
  person({
    givenName: 'Defne',
    familyName: 'Yıldırım',
    isFamilyNameFirst: false,
    language: 'tr',
    city: 'istanbul',
    isStaff: true,
    role: 'branch-manager',
  }),
  person({
    givenName: 'Lars',
    familyName: 'Østergaard',
    isFamilyNameFirst: false,
    language: 'da',
    city: 'kobenhavn',
    isStaff: true,
    role: 'mechanic',
  }),
  person({
    givenName: 'Zofia',
    familyName: 'Wójcik',
    isFamilyNameFirst: false,
    language: 'pl',
    city: 'krakow',
    isStaff: false,
  }),
  person({
    givenName: 'Jürgen',
    familyName: 'Weißenborn',
    isFamilyNameFirst: false,
    language: 'de',
    city: 'freiburg',
    isStaff: false,
  }),
  person({
    givenName: 'Siobhán',
    familyName: "O'Sullivan",
    isFamilyNameFirst: false,
    language: 'en',
    city: 'melbourne',
    isStaff: false,
  }),
  person({
    givenName: 'Joaquín',
    familyName: 'Etxeberria',
    isFamilyNameFirst: false,
    language: 'es',
    city: 'montreal',
    isStaff: false,
    phone: '+15145550142',
  }),
  person({
    givenName: 'João',
    familyName: 'Gonçalves',
    isFamilyNameFirst: false,
    language: 'pt',
    city: 'sao-paulo',
    isStaff: false,
  }),
  person({
    givenName: 'Valentina',
    familyName: 'Ospina',
    isFamilyNameFirst: false,
    language: 'es',
    city: 'bogota',
    isStaff: false,
  }),
  person({
    givenName: 'Thandiwe',
    familyName: 'Mokoena',
    isFamilyNameFirst: false,
    language: 'zu',
    city: 'cape-town',
    isStaff: true,
    role: 'mechanic',
  }),
  person({
    givenName: 'Layla',
    familyName: 'Benali',
    nativeName: 'ليلى بن علي',
    isFamilyNameFirst: false,
    language: 'ar',
    city: 'marrakesh',
    isStaff: false,
  }),
  person({
    givenName: 'Oksana',
    familyName: 'Kovalenko',
    nativeName: 'Оксана Коваленко',
    isFamilyNameFirst: false,
    language: 'uk',
    city: 'amsterdam',
    isStaff: false,
  }),
  person({
    givenName: 'Arjun',
    familyName: 'Raghunathan',
    isFamilyNameFirst: false,
    language: 'ta',
    city: 'pune',
    isStaff: false,
  }),
  person({
    givenName: 'Thị Mai',
    familyName: 'Nguyễn',
    nativeName: 'Nguyễn Thị Mai',
    isFamilyNameFirst: true,
    language: 'vi',
    city: 'melbourne',
    isStaff: false,
  }),
  person({
    givenName: 'Yuki',
    familyName: 'Tanaka',
    nativeName: '田中 由紀',
    isFamilyNameFirst: true,
    language: 'ja',
    city: 'kyoto',
    isStaff: true,
    role: 'branch-manager',
  }),
  person({
    givenName: 'Seo-yeon',
    familyName: 'Park',
    nativeName: '박서연',
    isFamilyNameFirst: true,
    language: 'ko',
    city: 'seoul',
    isStaff: false,
  }),
  person({
    givenName: 'Wei',
    familyName: 'Chen',
    nativeName: '陈伟',
    isFamilyNameFirst: true,
    language: 'zh',
    city: 'auckland',
    isStaff: false,
  }),
  person({
    givenName: 'Ólafur',
    familyName: 'Sigurðsson',
    isFamilyNameFirst: false,
    language: 'is',
    city: 'reykjavik',
    isStaff: false,
  }),
  person({
    givenName: 'Aroha',
    familyName: 'Ngata',
    isFamilyNameFirst: false,
    language: 'mi',
    city: 'auckland',
    isStaff: true,
    role: 'fleet-manager',
  }),
  person({
    givenName: 'Wulandari',
    isFamilyNameFirst: false,
    language: 'id',
    city: 'amsterdam',
    isStaff: false,
  }),
];
