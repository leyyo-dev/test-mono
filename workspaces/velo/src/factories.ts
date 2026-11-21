import { defineFactory, type Factory } from '@leyyo/test';
import { veloColours, veloModels } from './catalog.ts';
import { veloPeople } from './people.ts';
import { veloBranches, veloCities, veloCurrencies } from './places.ts';
import type {
  VeloBike,
  VeloMoney,
  VeloModel,
  VeloOrder,
  VeloRental,
  VeloRepairTicket,
} from './types.ts';

/** The time the made-up records start from. */
const START = Date.UTC(2026, 5, 1, 8, 0, 0);

/** The item of `list` for a sequence: the same one on every run. */
function pick<T>(list: readonly T[], sequence: number, step: number): T {
  return list[(sequence * step) % list.length] as T;
}

/** A price in euros in a city's currency, at the made-up rate, rounded to its minor unit. */
function priceIn(price: VeloMoney, city: string): VeloMoney {
  const code = veloCities.find((c) => c.id === city)?.currency ?? 'EUR';
  const currency = veloCurrencies.find((c) => c.code === code) ?? {
    code,
    minorUnits: 2,
    perEuro: 1,
  };
  const units = (price.amount / 100) * currency.perEuro;
  return { currency: code, amount: Math.round(units * 10 ** currency.minorUnits) };
}

const customers = veloPeople.filter((p) => !p.isStaff);
const mechanics = veloPeople.filter((p) => p.role === 'mechanic');
const eBikes = veloModels.filter((m) => m.category === 'e-bike');
/** Seeded factories over the Velo dictionary: the same records on every run. */
export interface VeloFactories {
  /** Bikes of every model, with a frame number, a size and a colour. */
  readonly bikes: Factory<VeloBike, 'sold' | 'rented'>;
  /** Orders of customers at branches, priced in the branch's currency. */
  readonly orders: Factory<VeloOrder, 'paid' | 'shipped' | 'cancelled'>;
  /** Repairs in the workshops, with a mechanic of the staff. */
  readonly repairTickets: Factory<VeloRepairTicket, 'in-progress' | 'done'>;
  /** Rides on the rental e-bikes. */
  readonly rentals: Factory<VeloRental, 'returned'>;
}

class VeloFactoriesImpl implements VeloFactories {
  readonly bikes: Factory<VeloBike, 'sold' | 'rented'> = defineFactory<VeloBike, 'sold' | 'rented'>(
    {
      build: ({ sequence }) => {
        const model: VeloModel = pick(veloModels, sequence, 7);
        return {
          id: `bike-${String(sequence)}`,
          model: model.id,
          frameNumber: `VL-${String(model.year)}-${String(sequence).padStart(6, '0')}`,
          size: pick(model.sizes, sequence, 3),
          colour: pick(veloColours, sequence, 5).id,
          status: 'in-stock',
        };
      },
      states: {
        sold: (bike) => ({ ...bike, status: 'sold' }),
        rented: (bike) => ({ ...bike, status: 'rented' }),
      },
    },
  );

  readonly orders: Factory<VeloOrder, 'paid' | 'shipped' | 'cancelled'> = defineFactory<
    VeloOrder,
    'paid' | 'shipped' | 'cancelled'
  >({
    build: ({ sequence }) => {
      const branch = pick(veloBranches, sequence, 5);
      const model = pick(veloModels, sequence, 11);
      const quantity = 1 + (sequence % 2);
      const unitPrice = priceIn(model.price, branch.city);
      return {
        id: `order-${String(sequence)}`,
        customer: pick(customers, sequence, 3).id,
        branch: branch.id,
        lines: [{ model: model.id, quantity, unitPrice }],
        total: { currency: unitPrice.currency, amount: unitPrice.amount * quantity },
        status: 'open',
        createdAt: new Date(START + sequence * 3_600_000).toISOString(),
      };
    },
    states: {
      paid: (order) => ({ ...order, status: 'paid' }),
      shipped: (order) => ({ ...order, status: 'shipped' }),
      cancelled: (order) => ({ ...order, status: 'cancelled' }),
    },
  });

  readonly repairTickets: Factory<VeloRepairTicket, 'in-progress' | 'done'> = defineFactory<
    VeloRepairTicket,
    'in-progress' | 'done'
  >({
    build: ({ sequence }) => ({
      id: `repair-${String(sequence)}`,
      bike: `bike-${String(sequence)}`,
      branch: pick(veloBranches, sequence, 3).id,
      mechanic: pick(mechanics, sequence, 1).id,
      issue: pick(
        [
          'A flat rear tyre',
          'The chain skips under load',
          'Squeaking disc brakes',
          'A loose headset',
        ],
        sequence,
        1,
      ),
      status: 'open',
    }),
    states: {
      'in-progress': (ticket) => ({ ...ticket, status: 'in-progress' }),
      done: (ticket) => ({ ...ticket, status: 'done' }),
    },
  });

  readonly rentals: Factory<VeloRental, 'returned'> = defineFactory<VeloRental, 'returned'>({
    build: ({ sequence }) => ({
      id: `rental-${String(sequence)}`,
      model: pick(eBikes, sequence, 1).id,
      customer: pick(customers, sequence, 5).id,
      branch: pick(veloBranches, sequence, 7).id,
      startedAt: new Date(START + sequence * 1_800_000).toISOString(),
      batteryPercent: 60 + ((sequence * 13) % 41),
    }),
    states: {
      returned: (rental) => ({
        ...rental,
        endedAt: new Date(Date.parse(rental.startedAt) + 2_700_000).toISOString(),
      }),
    },
  });
}

/**
 * Seeded factories over the Velo dictionary (`defineFactory` of `@leyyo/test`): the same records
 * on every run; their sequences go back to 1 with the resets of `testResets`.
 */
export const veloFactories: VeloFactories = new VeloFactoriesImpl();
