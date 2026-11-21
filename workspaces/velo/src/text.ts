import { DeveloperError } from '@leyyo/core';

/** Letters that do not fall apart into a base letter and a mark. */
const SPECIAL: Readonly<Record<string, string>> = {
  ı: 'i',
  ß: 'ss',
  ø: 'o',
  Ø: 'o',
  æ: 'ae',
  Æ: 'ae',
  ð: 'd',
  Ð: 'd',
  þ: 'th',
  Þ: 'th',
  ł: 'l',
  Ł: 'l',
};

/** The parts of an IBAN of a country: its length after the country and check digits. */
const IBAN_FORMS: Readonly<Record<string, { bank: string; account: number }>> = {
  // Made-up bank codes that no bank uses, so no IBAN reaches a real account.
  TR: { bank: '999990', account: 16 },
  NL: { bank: 'ZZZZ', account: 10 },
  DE: { bank: '99999999', account: 10 },
  DK: { bank: '9999', account: 10 },
  PL: { bank: '99999999', account: 16 },
  IS: { bank: '999999', account: 16 },
};
/** Text helpers of the Velo dictionary. */
export interface VeloTextTool {
  /**
   * The text in lower-case ASCII letters, digits and dots: marks dropped (`ğ` → `g`), the letters
   * without a base letter spelled out (`ß` → `ss`, `ø` → `o`, `ı` → `i`), other characters left out.
   */
  ascii(text: string): string;
  /**
   * A made-up IBAN of a country with valid check digits: a bank code no bank uses and the account
   * number padded with zeros.
   * @see ISO 13616
   * @throws {DeveloperError} `leyyo.test.velo.iban-country` for a country without an IBAN form here.
   */
  iban(country: string, account: number): string;
}

class VeloTextToolImpl implements VeloTextTool {
  ascii(text: string): string {
    const spelled = text.replace(/./gu, (c) => SPECIAL[c] ?? c);
    return spelled
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9.]/g, '');
  }

  iban(country: string, account: number): string {
    const form = IBAN_FORMS[country];
    if (form === undefined) {
      throw new DeveloperError('leyyo.test.velo.iban-country', 'No Velo IBAN for this country', {
        country,
        countries: Object.keys(IBAN_FORMS),
        hint: 'The Velo dictionary makes IBANs only for the countries of its cities that use them.',
        fix: 'Use one of the listed countries.',
      });
    }
    const bban = form.bank + String(account).padStart(form.account, '0');
    const digits = `${bban}${country}00`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    let rest = 0;
    for (let i = 0; i < digits.length; i++) {
      rest = (rest * 10 + Number(digits.charAt(i))) % 97;
    }
    return `${country}${String(98 - rest).padStart(2, '0')}${bban}`;
  }
}

/** Text helpers of the Velo dictionary: ASCII spellings for addresses, made-up IBANs. */
export const veloText: VeloTextTool = new VeloTextToolImpl();
