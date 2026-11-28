<!-- prettier-ignore-start -->
<!-- banner:start -->
```text
   ░██                        ░██                           ░██
   ░██                        ░██                           ░██
░████████░███████  ░███████░████████    ░██    ░██ ░███████ ░██ ░███████
   ░██  ░██    ░██░██         ░██░██████░██    ░██░██    ░██░██░██    ░██
   ░██  ░█████████ ░███████   ░██        ░██  ░██ ░█████████░██░██    ░██
   ░██  ░██              ░██  ░██         ░██░██  ░██       ░██░██    ░██
    ░████░███████  ░███████    ░████       ░███    ░███████ ░██ ░███████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 testing
🟩 sample-data
🟩 stable

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: stable — follows semantic versioning from 1.0.

# @leyyo/test-velo

Velo, the made-up bicycle shop chain of the Leyyo samples: one dictionary of cities, people,
brands, models, suppliers, branches, colours, reviews and logos, and seeded factories over it, so
tests, samples and docs draw the same data from one place.

> **Everything of Velo is made up**: the companies, brands, models, logos and people (common real
> names given to made-up people), the streets, phone numbers, IBANs and the `.example` e-mail
> addresses. Only the cities are real. Any likeness to a real company, product or person is by
> chance. See [Velo is made up](https://github.com/leyyo-dev/test-mono/blob/main/docs/velo.md).

```bash
npm install --save-dev @leyyo/test-velo
```

```ts
import { veloFactories, veloModels, veloPeople, veloFqns } from '@leyyo/test-velo';

const bikes = veloFactories.bikes.count(10).state('sold').make();
const order = veloFactories.orders.state('paid').make(); // priced in its branch's currency
const defne = veloPeople.find((p) => p.id === 'defne-yildirim'); // defne.yildirim@velo.example
```

| Export           | What                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `veloCities`     | 17 real cities in 17 countries, each for what it tests (scripts, time zones, letters)      |
| `veloCurrencies` | their ISO 4217 currencies; JPY, KRW and ISK have no minor unit; made-up rates              |
| `veloBranches`   | one branch per city: a real district on a made-up street                                   |
| `veloPeople`     | 19 made-up people with names from many languages; staff and customers                      |
| `veloChain`      | the chain itself                                                                           |
| `veloBrands`     | 8 bicycle brands, one per category (`BikeCategoryItems`)                                   |
| `veloModels`     | 4 models per brand, named from one theme in one language (Turkish trees, Dutch animals)    |
| `veloSuppliers`  | 5 parts suppliers with their country's legal form and made-up IBANs                        |
| `veloColours`    | 8 colours named in 13 languages                                                            |
| `veloReviews`    | short reviews in their authors' languages                                                  |
| `veloTestCards`  | Stripe's published test card numbers                                                       |
| `veloLogos`      | the SVG logos: icons without a name, except the chain's; each says it is fictional         |
| `veloFactories`  | `bikes`, `orders`, `repairTickets`, `rentals`: the same records on every run               |
| `veloFqns`       | the FQNs of the types, under `velo.` and the service (`velo.catalog.Bike`)                 |
| `veloText`       | `ascii` (Yıldırım → yildirim, Weißenborn → weissenborn) and `iban` with valid check digits |

- The factories are `defineFactory` factories of `@leyyo/test`; their sequences go back to 1
  with the resets of `testResets`.
- The rules of the dictionary (who approves a name, how names are checked) are the leyyo rule
  `prd.8`.
