# Todo

## Next

- [1][low] Move the repos to the shared Vitest helper for the **`module` condition** (dropped for
  the AWS SDK and the LLM SDKs): `vitestConditions.of(mode, sourceCondition)` of
  `@leyyo/test/vitest` exists, but no repo's `vitest.shared.ts` uses it yet; the 14 repos still copy
  it (audit of 2026-11-15, section 7).

## The Velo dictionary (user, 2026-11-18)

- [2][mid] Write `@leyyo/test-velo`: the one dictionary of the running example of
  leyyo/samples-mono (Velo, a bicycle shop chain: branches, a web shop, a repair workshop, a rental
  e-bike fleet, a parts supplier), so tests, samples and docs draw the same data from one place.
  - Typed, fixed records with FQNs under `velo.` (`velo.catalog.Brand`, `velo.catalog.BikeModel`,
    `velo.orders.Order`), and factories over them with `defineFactory`, seeded so a test gets the
    same values on every run.
  - Entities: Brand, BikeModel, Category (road, mountain, e-bike, city, kids, folding), Bike (frame
    number, size, colour), Part / Accessory, Supplier, City, Branch, Customer, Staff / Mechanic,
    Order / OrderLine, RepairTicket, Rental / Dock, Review.
  - Cities, real, approved by the user (2026-11-18), each for what it tests: İstanbul (Turkish
    letters, UTC+3), Amsterdam (summer time), København (ø, an exonym), Kraków (ó, spellings),
    Freiburg im Breisgau (a name of several words), Montréal (é, two languages: `fr-CA`, `en-CA`),
    São Paulo (ã, southern hemisphere), Bogotá (á), Cape Town (several official languages),
    Marrakesh (Arabic script, right to left), Pune (UTC+5:30), Kathmandu (UTC+5:45), Kyoto
    (kanji, UTC+9), Seoul (Hangul), Melbourne (summer time the other way), Auckland (UTC+12/+13),
    Reykjavík (í, UTC+0 without summer time).
  - Person names, real, approved by the user (2026-11-18), checked against slang in many languages:
    Defne Yıldırım, Lars Østergaard, Zofia Wójcik, Jürgen Weißenborn, Siobhán O'Sullivan, Joaquín
    Etxeberria, João Gonçalves, Valentina Ospina, Thandiwe Mokoena, Layla Benali (ليلى بن علي),
    Oksana Kovalenko (Оксана Коваленко), Arjun Raghunathan, Nguyễn Thị Mai (family name first),
    Yuki Tanaka (田中 由紀), Park Seo-yeon (박서연), Chen Wei (陈伟), Ólafur Sigurðsson, Aroha Ngata,
    Wulandari (one name, no family name).
  - E-mail addresses on the reserved `.example` TLD (RFC 2606), never a real domain: staff
    `defne.yildirim@velo.example`, customers `lars.ostergaard@mail.example`, suppliers
    `orders@<supplier>.example`; the local part is the name transliterated (Yıldırım → yildirim,
    Weißenborn → weissenborn, Nguyễn → nguyen, Østergaard → ostergaard). A test that must really
    deliver mail takes its address from an environment variable, never from the dictionary.
  - Brands, fake, approved by the user (2026-11-18), checked against slang and searched on the web
    for real bicycle brands (none found): Corvelli (Italian style, carbon road), Skarnø (Danish,
    city and commuting), Tsubaro (Japanese, folding), Yelkovan (Turkish, touring), Cordillo
    (Spanish and Latin American, mountain), Volthra (international, e-bike), Grauvak (German,
    gravel), Pipkin (British, kids). Bobbin was dropped: a real British kids' bike brand.
  - Suppliers, fake, approved by the user (2026-11-18), with the legal form of their country:
    Zincirli Parça A.Ş. (Türkiye, chains and cassettes), Spaakhuis B.V. (Netherlands, city bike
    parts), Kettenwerk Breisgau GmbH (Germany, gears and brakes), Pedalaria Ltda. (Brazil, pedals
    and saddles), Longcloud Rims Ltd (New Zealand, rims and spokes). Haakman Onderdelen B.V. and
    Southern Spoke Ltd were dropped: a real Dutch Haakman company and a Southern Spokes in Dunedin.
  - Fake logos, made by the user from these briefs: icons only, no name, except Velo's, the only
    logo with its name (lower-case "velo", the "o" a wheel, dark green). Corvelli a slanted wing
    stroke (red, cream); Skarnø a ring crossed by a diagonal like `ø` (ice blue); Tsubaro a
    square hanko seal holding a folded paper wing (navy, white); Yelkovan a minute hand joined
    with a compass needle (copper); Cordillo three sharp peaks (orange, anthracite); Volthra a
    lightning bolt joined with a "V" (electric purple); Grauvak a stone-textured hexagon (grey,
    mustard); Pipkin a smiling round pot whose handle is a wheel (several bright colours);
    Zincirli Parça a "Z" of chain links (steel grey); Spaakhuis a house drawn with spokes
    (orange); Kettenwerk Breisgau a spruce inside a gear (dark green); Pedalaria a pedal (yellow,
    green); Longcloud Rims a long cloud joined with the arc of a rim (night blue). No logo may
    resemble a real brand's. The files live in the package's `src/assets`, each SVG with a
    `<title>` and `<desc>` saying it is fictional.
  - A disclaimer page: every company, brand, product, logo and person of Velo is made up. The
    person names are common real names given to made-up people, so any likeness to a real person
    is by chance; the addresses, phone numbers, IBANs and e-mail addresses (`.example`) are made
    up too; only the cities are real places. Any likeness to a real company or product is by
    chance. Every place that names a brand or shows a logo links to it (docs,
    READMEs, sample pages and their footers). One page, `docs/velo.md` of this repository, linked
    by its GitHub URL: the leyyo repositories are private while the whole platform is being refactored;
    the user makes them public in one or two months (said 2026-11-18), and the links open from then
    on; when the docs site of
    Phase 6 exists, the page moves there and the links follow. The README of this package on npm
    carries the same text in short, since a README on npm is read without GitHub.
  - Models, by the user's rule (2026-11-18): each brand names its models from one theme
    (animals, flowers, vegetables, fruits, trees) in one language, a different pair per brand;
    checked against slang and real bicycle models:
    | Brand | Language | Theme | Models |
    | --- | --- | --- | --- |
    | Corvelli | Italian | birds | Rondine, Gheppio, Allodola, Martin Pescatore |
    | Skarnø | Danish | trees | Røn, Birk, Lind, Eg |
    | Tsubaro | Japanese | flowers | Kiku, Ume, Ajisai, Botan |
    | Yelkovan | Turkish | trees | Çınar, Ardıç, Ihlamur, Meşe |
    | Cordillo | Spanish | fruits | Chirimoya, Guanábana, Níspero, Pitahaya |
    | Volthra | Dutch | animals | Reiger, Ooievaar, Eekhoorn, Vos |
    | Grauvak | German | vegetables | Kürbis, Rettich, Fenchel, Pastinake |
    | Pipkin | English | flowers | Bluebell, Primrose, Snowdrop, Marigold |
    Left out as real models or brands: Orca (Orbea), Marlin (Trek), Chameleon (Santa Cruz),
    Rockhopper (Specialized), Larkspur (Marin), Orange (Gazelle), Ocelot (Instinctiv, Bianchi),
    Daisy (Glerc, Jamis), and the brands Condor, Fuji, Mango, Lime, Puma, Frog.
  - The slang check of every name (user, 2026-11-18): only strong words count, in any language:
    sexual and vulgar words, and insults and slurs (in Turkish, words like "sikmek", "orospu",
    "pezevenk", "ibne"). Mild or harmless slang ("bog", a nickname) is no reason to drop a name.
  - Branch names, street names, review texts and colour names: left to Claude by the user
    (2026-11-18), the same way: mixed languages and themes, checked against slang and real
    companies. Branches are "Velo" and the district (Velo Kadıköy, Velo Jordaan); streets are
    fake, in the language and style of their city (no real street with a fake number, so no
    address is a real home); reviews are two or three short sentences per language; colours carry
    their name in every language of the cities.
  - By rule, not by approval: the currency of each city's country (TRY, EUR, DKK, PLN, CAD, BRL,
    COP, ZAR, MAD, INR, NPR, JPY, KRW, AUD, NZD, ISK; JPY, KRW and ISK have no minor unit), phone
    numbers in the ranges kept for fiction where a country has one (check the others), postal codes
    in each country's form, IBANs with a valid check digit on a fake bank code, card numbers only
    from the payment providers' published test numbers.
