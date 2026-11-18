/**
 * The FQNs of the Velo types, under `velo.` and the service, like Leyyo's own `leyyo.` (leyyo rule
 * `prd.8.2`). Tests and samples name their DTOs with them.
 */
export const veloFqns = {
  bikeCategory: 'velo.catalog.BikeCategory',
  brand: 'velo.catalog.Brand',
  model: 'velo.catalog.BikeModel',
  bike: 'velo.catalog.Bike',
  colour: 'velo.catalog.Colour',
  review: 'velo.catalog.Review',
  supplier: 'velo.purchasing.Supplier',
  city: 'velo.branches.City',
  branch: 'velo.branches.Branch',
  person: 'velo.people.Person',
  order: 'velo.orders.Order',
  orderLine: 'velo.orders.OrderLine',
  repairTicket: 'velo.workshop.RepairTicket',
  rental: 'velo.rental.Rental',
} as const;
