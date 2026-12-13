# What a Royal Caribbean login can see

Findings from running `tools/dev/explore_account.py` against the owner's
account in September 2026 (one upcoming Harmony sailing, three
purchases: a beverage package, an arcade credit and a shore excursion). The
explorer calls each endpoint below once and writes a values-free shape report.
Re-run it before relying on anything marked *unverified*, and again on board or
after online check-in, when more fields fill in.

Everything here reaches the app through `cruise_sync.py --login` and the
paste-in backup, or through the settings page's Advanced download, where the
phone companion signs in once and makes the same calls (`royal.fetchMine`, from
1.4.7; `docs/DATA_FORMAT.md`, `mine`), and through the Android app's Cruise >
Download with login (`android/royal/` `RoyalClient`, the same calls). What the sync tool already
copies into the bundle is marked **In the bundle**; the rest is not used.

All endpoints are on `aws-prd.api.rccl.com` with headers `AppKey`,
`Access-Token` and `account-id` / `vds-id` (the token's `sub`). Commerce paths
start with `/en/royal/web/commerce-api`. Endpoint knowledge comes from
jdeath/CheckRoyalCaribbeanPrice (MIT).

## Endpoints and what they hold

| # | Endpoint | Worked | Useful contents |
|---|---|---|---|
| 1 | `/en/royal/web/v3/guestAccounts/{accountId}` | yes | Name, birth date, contact details, loyalty tiers. Nothing the app needs. |
| 2 | `/en/royal/web/v1/guestAccounts/loyalty/info` | yes | Crown & Anchor tier and points, co-brand card points. Not needed. |
| 3 | `/en/royal/web/v1/guestAccounts/loyalty/history/summary?loyaltyNumber=` | yes | Total nights and trips. Not needed. |
| 4 | `/v1/profileBookings/enriched/{accountId}?brand=R&includeCheckin=true` | yes | Every booking: ship, sail date, stateroom, **deck**, **muster station**, passengers (with a terminal **arrival time** after check-in), paid in full, booking status. |
| 5 | `/en/royal/web/v3/ships/voyages/{ship}{YYYYMMDD}/enriched` | yes | Sailing details: per-port **gangway down/up times**, port **points of interest with coordinates**, embark port **time zone** and terminal (address, coordinates), check-in window, health questionnaire window. |
| 6 | `commerce-api/cart/v1/obc/reservations/{reservationId}` | yes | Onboard credit amount and currency. |
| 7 | `commerce-api/catalog/v2/promotions/list` | no reply | Timed out once; not needed. |
| 8 | `commerce-api/calendar/v1/{ship}/orderHistory` | yes | Orders (mine and ones others booked for me) with totals and status. |
| 9 | `commerce-api/calendar/v1/{ship}/orderHistory/{orderCode}` | yes | Each order's items: title, category, the **booked session** (date, time, cruise day, port), guests and prices. |
| 10 | `commerce-api/catalog/v2/{ship}/categories/{category}/products/{product}` | yes | The product page: description, what to wear/bring, age limits, duration, and every offering with **meeting time** and **end time**. |

## Findings

### Booked excursions carry their time (answers the brief's open question)

- Order items have `offering.dateTime` (`YYYY-MM-DDTHH:MM:SS`, apparently
  ship/port-local like the schedule), `offering.dayOfCruise` (1 = embark day),
  `portCode` and `portLocation`. Seen on a shore excursion
  (`productTypeCategory.id` `pt_shoreX`, `salesUnit` `PER_SEAT`,
  `variantType` `TimeBasedVariant`). **In the bundle** as `date`, `time`, `day`
  and `port` on the order.
- Packages and credits (`pt_beverage` `PER_DAY`, `pt_arcades` `PER_PACKAGE`)
  have every offering field `null`. **In the bundle** without a time.
- In the order, `meetingTime`, `endDateTime` and `meetingLocation` were `null`.
  The product's catalog page lists offerings with `meetingTime` and
  `endDateTime` filled in, and `durationInMins`. The sync tool fetches that page
  only for timed orders and matches the booked offering by `id` (form
  `CODE-HMYYYYMMDD-A`) or `dateTime`. **In the bundle** as `meet`, `end` and
  `minutes`. *Unverified:* whether the catalog page's offering for the booked
  session is always the one returned; `meetingLocation` was `null` everywhere.
- **Shows (owner's sailing, 2026-11-08):** free theater reservations made in
  the Royal app come through order history as `pt_show` items with the same
  `offering` fields (date, time, cruise day) and the catalog's end time. Their
  `portCode` is a venue code (`AQUA_HM`, `ICE_HM`, `ROYAL_HM`, sometimes none),
  not a port. Title, date and time match the public schedule's session, so the
  app shows a booked show once, as that event at its venue (`docs/DESIGN.md`
  §7.7). *Unverified:* dining and spa. Probably the same `offering` fields as
  `pt_dining` and similar; book one and re-run the explorer to check.
- **To check (owner, 2026-09-28): the main dining room assignment.** Royal
  assigns every stateroom a dining room (on the SeaPass and in the Royal app).
  Once the owner's sailing has its schedule (about two weeks before),
  re-run the explorer and look for it in the booking (`profileBookings`) and
  the voyage data. If it's there, add it to `mine` in both producers
  (`docs/DATA_FORMAT.md`) and let the Advanced download fill Me's Main dining
  room like muster (`From booking`). Until then it's typed in (1.4.8). On the
  freeze checklist in `docs/PLAN.md`.
- An order's `guests` can include people from **other staterooms and
  bookings** (a group booking listed a third guest with a different cabin and
  reservation id). The bundle's `guests` counts them all.
- Cancelled guests have `orderStatus: CANCELLED`; the sync tool drops those and
  cancelled orders and items.
- Prices come with a lot of `-999.99` placeholders (`discount`, `bonus`,
  `onboardCredit`, `refund`). Use `totalPrice.value` or the guest's
  `priceDetails.total` if prices are ever needed.

### Cabin details for My info

- The booking has `deckNumber` and `musterStation` (seen on one of two
  bookings, presumably once a cabin is assigned). **In the bundle** as `deck` and
  `muster`. The Me tab fills them from the booking when empty (1.3.3); a hand
  edit still wins.
- `passengers[].arrivalTime` (terminal arrival appointment) is empty until
  online check-in. **In the bundle** as `arrival` when set. *Unverified format*;
  the sync tool converts common time spellings to `HH:MM` and otherwise keeps
  Royal's text.
- **Linked bookings (owner, 2026-10-24).** A family member's reservation
  linked to the account lists in `profileBookings` beside your own, with the
  same ship and sail date, and Royal may list it first. Both producers used to
  take the first match and filled the Me tab and purchases from the wrong
  booking. Now, when several match, they ask the profile (endpoint 1) once and
  keep the booking whose `passengers` or `passengersInStateroom` holds the
  signed-in guest: the same Crown & Anchor number (`loyaltyInformation.
  crownAndAnchorId` against a guest's `loyaltyNumber`), else the same first and
  last name (`personalInformation`), with the birth date when both list one.
  *Unverified:* those field names on the profile and on booking guests (from
  jdeath's project and the September shape report); when nothing matches the
  first booking is kept and `mine.bookingUnsure` is set, and the usage log says
  "not sure which is yours". Re-run the explorer to confirm. When no booking
  matches the chosen sailing, the error lists the ship and date of each booking
  on the account, so a wrong date in the picker shows.
- `hasFlight`, `onlineCheckinStatus` (empty before check-in),
  `passengersInStateroom` (cabin mates' names and ages) are also there. Not
  copied: the app has no use for them and they are personal.

### Port days (all-aboard, time ashore, sun reminders)

- `itinerary.portInfo[]` has `gangwayDown` and `gangwayUp` on port days (4 of 8
  days on a 7-night sailing; not on sea, embark or debark days). **In the
  bundle** under `ports` by cruise day. Format (owner's sailing, November
  2026): `HHMMSS` (`153000`), read as `HH:MM` from 1.6.17; before that the
  bundle kept the text and no all-aboard came from it. The sailing seen also
  listed `gangwayUp` on embark day and `gangwayDown` on debark day. *Unverified:*
  the meaning. A readable `gangwayUp` is the day's all-aboard by default
  (Phase 3 item 23), shifted in 5-minute steps on the Days tab. Still to check
  against the Daily Planner on board that it's when you must be back.
- `portInfo[].pointsOfInterest[]` sometimes has `latitude`/`longitude` (3 of
  16 points). **In the bundle** as `lat`/`lon` of the first point with
  coordinates: approximate, but good enough for the sunrise/sunset formula
  (sun reminders, now a future concept in the brief) in place of the built-in
  port table.
- `portInfo[].bazaarDayType` (`ANCHOR` / `DESTINATION`) might mark tender ports.
  Not copied: the app treats a day as a tender day when the itinerary's day type
  contains `TENDER`. Check against a known tender port first.
- `departurePortInformation.timeZoneName` gives the embark port's time zone.
  **In the bundle** as `embarkTimeZone`. Might help the ship-time default; port
  time zones per day are not listed.
- `departurePortInformation.terminals[]` has the terminal's address and
  coordinates. Not copied; a candidate for the Later "back to the ship" pin.

### The Cruise Planner product list (probe, 2026-11-24)

What the planner's own pages call, found from Royal's public web config and the signed-in Cruise Planner
for the owner's sailing; run once through `catalog_probe2.py` and used by the Android picker
(`RoyalClient.fetchCatalog`).

- `POST /en/royal/web/graphql`, operation `WebProductsByCategory`, with login headers. Variables: `category`,
  `passengerId` and `reservationId` (from the booking in endpoint 4), `shipCode`, `sailDate` (`YYYY-MM-DD`),
  `pageSize` (**at most 24**), `currentPage` from 0, `currencyCode`, a `filter`. Per product: `id`, `baseId`,
  `title`, `type { id }` (the `pt_...` id), `price` (**a list**: `promotionalPrice`, `shipboardPrice`,
  `formattedBasePrice`, `formattedPromotionalPrice`, `salesUnit { code }`), `bookingEligibility`, `stock`.
- Category names that answered: `beverage` (17 items), `internet` (3), `dining` (32), `shorex` (132),
  `spa` (125), `activities` and `onboardActivities` (25), `packages` (8), `photo` (7), `celebrations` (40),
  `royalbeachclub` (19), `roomdelivery` (27). `entertainment`, `merchandise`, `perfectday` and `vip` returned
  an exception (wrong names).
- Type ids seen: `pt_packages` and `pt_beverage` (drink packages), `pt_internet`, `pt_shoreX`, `pt_spa`,
  `pt_dining`, `pt_onboardActivities`, `pt_arcades`. The same product can be listed under several
  categories (a Party package under beverage, internet and packages), so a watch keeps the type id and
  product id as listed. Planner product page URL: `/account/cruise-planner/category/{category}/product/{id}`.
- Prices: `promotionalPrice` is empty when there is no discount (use `formattedBasePrice`); `shipboardPrice`
  was empty for every item before sailing; `salesUnit.code` is `perDay`, `perNight`, `perSeat` or `perPackage`.
- *Unverified:* categories with no products in the date range, why `beverage` showed 14 of 17 (probably variant
  products), the child price, and whether the call works long after sailing.
- Also in Royal's public `endpoints.min.json`: `GET catalog/v2/{ship}/home` and `categories` (need
  `startDate=YYYYMMDD`, `passengerId`, `reservationId`, `currencyIso`, `regionCode`) and `catalog-unauth` variants.

### Other data

- Onboard credit amount (endpoint 6): a starting balance for the Later
  spending log. Not copied.
- The catalog page also has `whatToWear`, `whatToBring`, `importantNote`,
  `highlights`, age `restrictions` and `activityLevel`. A future excursion
  details screen could show a short "bring" line; not copied (long text).
- `smartShipCapabilities`, check-in and health questionnaire windows: not
  needed at sea.

## How the app uses it

Built in Phase 3 (`docs/PROJECT_BRIEF.md`, items 22-24; screens in
`docs/DESIGN.md`): booked excursions and other timed orders on Today with
reminders (§7.7), the excursion's end on the port-day bar (§4.2), the Me tab
prefilled from the booking (§12.6), gangway times as the default all-aboard
(§12.3), and the terminal arrival card on embark day (§4.3). Port coordinates
are kept for sun reminders, a future concept in the brief.

The Android app can also read the guest's own calendar (**Ship Wi-Fi mode**,
off by default): the Royal app's `MobileAppCalendarScheduledActivities` query
on `https://api.rccl.com/en/royal/mobile/graphql`, with the web sign-in and
public AppKey, plus the `passengerId` and `bookingId` of the profile bookings
list. It gives each entry's title, ship time (written with a `Z`) and venue,
including free "add to calendar" entries that the order history doesn't have.
Read only. The matching events are starred (`docs/DATA_FORMAT.md`).

## The enriched bookings list is refused (since 2026-12-10)

`GET /v1/profileBookings/enriched/<account>` answers 403 (an edge "Access Denied" page) for every client,
whatever the headers, host or TLS fingerprint. The plain list `GET /v1/profileBookings/<account>?brand=R`
still answers 200 with `bookingId`, `passengerId`, `shipCode`, `sailDate`, `numberOfNights` and a few ids, but
no stateroom, deck, muster station or arrival time. Every client (watch companion, sync tool, Windows app,
Android app) now falls back to the plain list when the enriched one is refused: the booked items and the
Cruise Planner list work as before, and the Android app keeps the stateroom, deck, muster station and arrival
time it saved earlier. The room details can still be typed in Settings.
