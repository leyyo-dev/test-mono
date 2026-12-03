import { beforeEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { DeveloperError, Field, Fqn } from '@leyyo/core';
import { defineFactory } from '@leyyo/test';
import {
  BikeCategoryItems,
  veloBranches,
  veloBrands,
  veloCities,
  veloColours,
  veloCurrencies,
  veloFactories,
  veloLogos,
  veloModels,
  veloPeople,
  veloReviews,
  veloSuppliers,
  veloTestCards,
  veloText,
} from '@leyyo/test-velo';

/** The DeveloperError key of what `call` threw, or `undefined`. */
function codeOf(call: () => unknown): string | undefined {
  try {
    call();
  } catch (e) {
    return e instanceof DeveloperError ? e.code : undefined;
  }
  return undefined;
}

/** Whether the IBAN's check digits are right, computed without the dictionary's code. */
function isIbanValid(iban: string): boolean {
  const moved = iban.slice(4) + iban.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return BigInt(digits) % 97n === 1n;
}

/** Whether the card number passes the Luhn check. */
function isLuhnValid(number: string): boolean {
  let sum = 0;
  for (let i = 0; i < number.length; i++) {
    let d = Number(number.charAt(number.length - 1 - i));
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Whether the ids are unique. */
function isUnique(ids: readonly string[]): boolean {
  return new Set(ids).size === ids.length;
}

/** The order a Velo client sends; its factory samples it from the fields (site card test-data). */
@Fqn('velo.orders.CreateOrder')
class CreateOrderDto {
  @Field('leyyo.core.PlainText')
  branch!: string;
  @Field('leyyo.core.Integer')
  quantity!: number;
}

// leyyo-sample-start: test#1
export const orders = defineFactory({ type: CreateOrderDto });
const list = orders.count(20).make();

const velo = veloFactories.orders.count(20).make();
// order-1 at velo-montreal in CAD ... JPY 207840, ISK 299850
// leyyo-sample-end

describe('places', () => {
  test('[test-t111] 17 cities in 17 countries, each with its currency and a valid time zone', () => {
    assert.equal(veloCities.length, 17);
    assert.equal(new Set(veloCities.map((c) => c.country)).size, 17);
    assert.ok(isUnique(veloCities.map((c) => c.id)));
    for (const city of veloCities) {
      assert.ok(
        veloCurrencies.some((c) => c.code === city.currency),
        city.id,
      );
      assert.doesNotThrow(() => new Intl.DateTimeFormat('en', { timeZone: city.timeZone }));
    }
  });

  test('[test-t112] JPY, KRW and ISK have no minor unit, the others two', () => {
    const none = veloCurrencies.filter((c) => c.minorUnits === 0).map((c) => c.code);
    assert.deepEqual(none.sort(), ['ISK', 'JPY', 'KRW']);
    assert.ok(veloCurrencies.every((c) => c.minorUnits === 0 || c.minorUnits === 2));
  });

  test('[test-t113] one branch per city, named Velo and the district; managers are staff', () => {
    assert.deepEqual(
      veloBranches.map((b) => b.city),
      veloCities.map((c) => c.id),
    );
    for (const branch of veloBranches) {
      assert.equal(branch.name, `Velo ${branch.address.district}`);
      if (branch.manager !== undefined) {
        const manager = veloPeople.find((p) => p.id === branch.manager);
        assert.equal(manager?.role, 'branch-manager');
      }
    }
  });
});

describe('people', () => {
  test('[test-t114] 19 people with unique ids, each in a Velo city', () => {
    assert.equal(veloPeople.length, 19);
    assert.ok(isUnique(veloPeople.map((p) => p.id)));
    assert.ok(veloPeople.every((p) => veloCities.some((c) => c.id === p.city)));
  });

  test('[test-t115] addresses on .example: staff at velo.example, the others at mail.example', () => {
    for (const p of veloPeople) {
      assert.match(p.email, /^[a-z0-9.]+@(velo|mail)\.example$/);
      assert.equal(p.email.endsWith('@velo.example'), p.isStaff, p.id);
    }
    const emails = veloPeople.map((p) => p.email);
    for (const email of [
      'defne.yildirim@velo.example',
      'lars.ostergaard@velo.example',
      'jurgen.weissenborn@mail.example',
      'siobhan.osullivan@mail.example',
      'olafur.sigurdsson@mail.example',
      'wulandari@mail.example',
    ]) {
      assert.ok(emails.includes(email), email);
    }
  });

  test('[test-t116] one name without a family name; phones only in the range kept for fiction', () => {
    assert.deepEqual(
      veloPeople.filter((p) => p.familyName === undefined).map((p) => p.id),
      ['wulandari'],
    );
    for (const p of veloPeople.filter((x) => x.phone !== undefined)) {
      assert.match(p.phone ?? '', /^\+1\d{3}55501\d{2}$/);
    }
  });
});

describe('catalog', () => {
  test('[test-t117] 8 brands, one per category, 4 models each, in the categories of the literal', () => {
    assert.equal(veloBrands.length, 8);
    assert.deepEqual(
      [...new Set(veloBrands.map((b) => b.category))].sort(),
      [...BikeCategoryItems].sort(),
    );
    for (const brand of veloBrands) {
      const models = veloModels.filter((m) => m.brand === brand.id);
      assert.equal(models.length, 4, brand.id);
      assert.ok(models.every((m) => m.category === brand.category));
    }
    assert.ok(isUnique(veloModels.map((m) => m.id)));
  });

  test('[test-t118] the IBANs of the suppliers have valid check digits', () => {
    const ibans = veloSuppliers.flatMap((s) => (s.iban === undefined ? [] : [s.iban]));
    assert.equal(ibans.length, 3);
    assert.ok(ibans.every(isIbanValid), ibans.join(', '));
    for (const country of ['TR', 'NL', 'DE', 'DK', 'PL', 'IS']) {
      assert.ok(isIbanValid(veloText.iban(country, 42)), country);
    }
    assert.equal(veloText.iban('TR', 1).length, 26);
  });

  test('[test-t119] every colour is named in the same languages; reviews name real models and people', () => {
    const languages = Object.keys(veloColours[0]?.names ?? {}).sort();
    assert.equal(languages.length, 13);
    assert.ok(veloColours.every((c) => Object.keys(c.names).sort().join() === languages.join()));
    for (const review of veloReviews) {
      assert.ok(
        veloModels.some((m) => m.id === review.model),
        review.model,
      );
      assert.ok(
        veloPeople.some((p) => p.id === review.author),
        review.author,
      );
    }
  });

  test('[test-t120] the test cards pass the Luhn check', () => {
    assert.ok(veloTestCards.every((c) => isLuhnValid(c.number)));
  });
});

describe('logos', () => {
  test('[test-t121] every logo says it is fictional; only the chain writes its name', () => {
    assert.equal(veloLogos.ids.length, 14);
    for (const id of veloLogos.ids) {
      const svg = readFileSync(veloLogos.fileOf(id), 'utf8');
      assert.match(svg, /<title id="t">[^<]+\(fictional\)<\/title>/, id);
      assert.match(svg, /<desc id="d">A fictional logo/, id);
      assert.doesNotMatch(svg, /<text/, id);
    }
  });

  test('[test-t122] an unknown id is a developer error', () => {
    assert.equal(
      codeOf(() => veloLogos.fileOf('nope')),
      'leyyo.test.velo.logo-unknown',
    );
    assert.equal(
      codeOf(() => veloText.iban('US', 1)),
      'leyyo.test.velo.iban-country',
    );
  });
});

describe('factories', () => {
  beforeEach(() => {
    veloFactories.bikes.$testReset();
    veloFactories.orders.$testReset();
    veloFactories.rentals.$testReset();
    veloFactories.repairTickets.$testReset();
  });

  test('[test-t123] the same records on every run', () => {
    const first = veloFactories.bikes.count(5).make();
    veloFactories.bikes.$testReset();
    assert.deepEqual(veloFactories.bikes.count(5).make(), first);
    assert.match(first[0]?.frameNumber ?? '', /^VL-2026-000001$/);
  });

  test('[test-t124] an order is priced in its branch currency, whole in its minor unit', () => {
    for (const order of veloFactories.orders.count(17).make()) {
      const branch = veloBranches.find((b) => b.id === order.branch);
      const city = veloCities.find((c) => c.id === branch?.city);
      assert.equal(order.total.currency, city?.currency);
      assert.ok(Number.isInteger(order.total.amount));
      const line = order.lines[0];
      assert.equal(order.total.amount, (line?.unitPrice.amount ?? 0) * (line?.quantity ?? 0));
    }
  });

  test('[test-t125] states and the other factories', () => {
    assert.equal(veloFactories.orders.state('paid').make().status, 'paid');
    assert.equal(veloFactories.repairTickets.state('done').make().status, 'done');
    const rental = veloFactories.rentals.state('returned').make();
    assert.ok(rental.endedAt !== undefined && rental.endedAt > rental.startedAt);
    assert.ok(veloModels.some((m) => m.id === rental.model && m.category === 'e-bike'));
  });

  test('[test-t126] a factory of a DTO samples its fields; the Velo orders bring their own currencies (site card test-data)', () => {
    assert.equal(list.length, 20);
    for (const order of list) {
      assert.equal(typeof order.branch, 'string');
      assert.ok(Number.isInteger(order.quantity));
    }
    assert.equal(new Set(list.map((o) => o.branch)).size, 20);
    assert.deepEqual(
      [velo[0]?.id, velo[0]?.branch, velo[0]?.total.currency],
      ['order-1', 'velo-montreal', 'CAD'],
    );
    const amounts = velo.map((o) => `${o.total.currency} ${String(o.total.amount)}`);
    assert.ok(amounts.includes('JPY 207840'));
    assert.ok(amounts.includes('ISK 299850'));
  });
});

describe('text', () => {
  test('[test-t127] ASCII spellings of the names', () => {
    assert.equal(veloText.ascii('Yıldırım'), 'yildirim');
    assert.equal(veloText.ascii('Weißenborn'), 'weissenborn');
    assert.equal(veloText.ascii('Østergaard'), 'ostergaard');
    assert.equal(veloText.ascii('Nguyễn'), 'nguyen');
    assert.equal(veloText.ascii('Sigurðsson'), 'sigurdsson');
    assert.equal(veloText.ascii("O'Sullivan"), 'osullivan');
  });
});
