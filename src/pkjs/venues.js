// Built-in venue table: where each venue in Royal's schedule is on the ship
// (docs/DESIGN.md §12.2). Phone-only app knowledge, keyed by the venue
// name exactly as royal.clean() produces it; the bundle format doesn't change.
//
// Harmony of the Seas values come from Royal's own deck plans for sailings from
// May 21, 2026 (after the spring 2026 refit), cross-checked with
// cruisedeckplans.com and CruiseMapper. Decks are the decks you can walk in on;
// a venue with entrances on several decks lists them all, and directions use
// the one nearest to where you're coming from. The Main Dining Room is the
// exception: guests are assigned a floor, and Royal's schedule names each floor
// as its own venue ("Main Dining Room 5").
// Position is relative to the two elevator banks: Fore is forward of the forward
// bank, Aft is aft of the aft bank, Mid is between them. Null position = the
// venue runs the length of the ship.

var AREAS = ['Central Park', 'Boardwalk', 'Royal Promenade', 'Pool & Sports Zone',
  'Vitality Spa & Fitness', 'Entertainment Place', 'Youth Zone'];
var ASHORE = 'Ashore';

var CP = 'Central Park';
var BW = 'Boardwalk';
var RP = 'Royal Promenade';
var PS = 'Pool & Sports Zone';
var VS = 'Vitality Spa & Fitness';
var EP = 'Entertainment Place';
var YZ = 'Youth Zone';

// Rows: [name, deck or [entrance decks], position, neighborhood, check, place]
//   check: the fields the sources don't confirm, as letters: d = deck,
//     p = position, n = neighborhood.
//   place: 1 for common places that aren't schedule venues (for the ship
//     directory later).
// Aliases: [name, target].
var SHIPS = {
  HM: {
    // Checked deck by deck against Royal's own Harmony deck plans (sail dates
    // May 21, 2026 - Apr 10, 2027, profile 2396) on Sep 24, 2026. Names follow
    // the labels on those plans; other names Royal uses are in aliases below.
    // Positions were then measured against the elevator banks on the same plans
    // (ship map data), which moved PADI Shop to Aft and Coastal Kitchen, Suite
    // Lounge and The Perfect Storm Waterslides to Mid.
    // Refit names (2026-09-29): the plans still carry some pre-refit labels.
    // Where the schedule (4 sailings, Oct 1-13), post-refit reports and Royal's
    // app agree, the table follows them (tools/shipmap/conflicts-HM.json,
    // status "likely"); the old names are aliases.
    venues: [
      // Deck 3
      ['Main Dining Room 3', 3, 'Aft', RP, 'n'],
      // Deck 4: Entertainment Place
      ['Royal Theater', [3, 4, 5], 'Fore', EP, ''],
      ['Main Dining Room 4', 4, 'Aft', RP, 'n'],
      ['Izumi', 4, 'Aft', EP, 'n'],
      ['Casino Royale', 4, 'Mid', EP, ''],
      ['Studio B', 4, 'Mid', EP, ''],
      ['Art Gallery', 4, 'Mid', EP, ''],
      ['Laser Tag', 4, 'Mid', EP, 'p', 1],
      // Deck 5: Royal Promenade and the spa
      ['Vitality Spa', 5, 'Fore', VS, ''],
      ['Royal Promenade', 5, null, RP, ''],
      ['Running Track', 5, null, null, 'n'],
      ['Rising Tide Bar', [5, 8], 'Mid', RP, ''],
      ['Cafe Promenade', 5, 'Mid', RP, ''],
      ["Sorrento's", 5, 'Mid', RP, ''],
      ['Pesky Parrot', 5, 'Mid', RP, ''],
      ['Boleros', 5, 'Mid', RP, ''],
      ['On Air', 5, 'Mid', RP, ''],
      ['Boot & Bonnet Pub', 5, 'Mid', RP, ''],
      ['NextCruise Office', 5, 'Mid', RP, ''],
      ['Port & Shopping Desk', 5, 'Mid', RP, ''],
      ['Starbucks', 5, 'Mid', RP, ''],
      ['Promenade Shops', 5, 'Mid', RP, ''],
      ['Royal Shops', 5, 'Mid', RP, ''],
      ['Port Merchants', 5, 'Mid', RP, ''],
      ['Regalia Fine Jewelry', 5, 'Mid', RP, ''],
      ['Regalia Watches', 5, 'Mid', RP, ''],
      ['Solera', 5, 'Mid', RP, ''],
      ['Prince & Greene', 5, 'Mid', RP, ''],
      ['Pandora', 5, 'Mid', RP, 'd'],
      ['Kids Shop', 5, 'Mid', RP, 'dpn'],
      ['Main Dining Room 5', 5, 'Aft', RP, 'n'],
      // Deck 6: the Boardwalk aft, Vitality forward
      ['Fitness Center', 6, 'Fore', VS, ''],
      ['Schooner Bar', 6, 'Mid', RP, 'n'],
      ['Focus Photo Gallery', 6, 'Mid', RP, 'n'],
      ['Shore Excursions', 6, 'Mid', RP, 'n'],
      ['Loyalty Desk', 6, 'Mid', RP, 'n'],
      ['Picture This', 6, 'Mid', RP, 'dpn'],
      ['Boardwalk', 6, 'Aft', BW, ''],
      ['AquaTheater', [5, 6], 'Aft', BW, ''],
      ['Playmakers Sports Bar & Arcade', 6, 'Aft', BW, ''],
      ['Johnny Rockets', 6, 'Aft', BW, ''],
      ['Boardwalk Dog House', 6, 'Aft', BW, ''],
      ['Carousel', 6, 'Aft', BW, ''],
      ['Luckey Climber', 6, 'Aft', BW, ''],
      ['Arcade', 6, 'Aft', BW, ''],
      // Deck 7 (the plans show it here; the flag stays so the tests keep a
      // deck-only example: tap "Looks right" on the phone)
      ['Rock Climbing Wall', 7, 'Aft', BW, 'd'],
      // Deck 8: Central Park
      ['Central Park', 8, 'Mid', CP, ''],
      ['Chops Grille', 8, 'Mid', CP, ''],
      ['150 Central Park', 8, 'Mid', CP, ''],
      ['Park Cafe', 8, 'Mid', CP, ''],
      ["Giovanni's Italian Kitchen", 8, 'Mid', CP, ''],
      ['Trellis Bar', 8, 'Mid', CP, ''],
      ["Giovanni's Wine Bar", 8, 'Mid', CP, ''],
      ['Hublot', 8, 'Mid', CP, ''],
      ['Omega', 8, 'Mid', CP, ''],
      ['Cartier', 8, 'Mid', CP, ''],
      ['Breitling', 8, 'Mid', CP, 'dn'],
      ['Messika Boutique', 8, 'Mid', CP, 'dn'],
      ['Roberto Coin Boutique', 8, 'Mid', CP, 'dn'],
      ['Dazzles', [8, 9], 'Aft', CP, 'n'],
      // Deck 14: Adventure Ocean forward, card room aft
      ['Card Room', 14, 'Aft', null, 'n'],
      ['Adventure Ocean Theater', 14, 'Fore', YZ, ''],
      ["Kids' Avenue", 14, 'Fore', YZ, ''],
      ['Play', 14, 'Fore', YZ, ''],
      ['Adventure Science', 14, 'Fore', YZ, ''],
      ['Adventure Art', 14, 'Fore', YZ, ''],
      ['Nursery', 14, 'Fore', YZ, ''],
      ['Royal Escape Room', 14, 'Fore', YZ, ''],
      ['AO Workshop', 14, 'Fore', YZ, 'd'],
      ['Arena & Hangouts (Ages 6-12)', 14, 'Fore', YZ, 'd'],
      // Deck 15: pool deck and teen area
      ['Solarium', 15, 'Fore', PS, ''],
      ['Pool Deck', 15, 'Mid', PS, ''],
      ['The Lime & Coconut', [15, 16], 'Mid', PS, ''],
      ['Sports Pool', 15, 'Mid', PS, ''],
      ['PADI Shop', 15, 'Aft', PS, ''],
      ['Harmony Dunes', 15, 'Aft', PS, ''],
      ['Sports Court', 15, 'Aft', PS, ''],
      ['Table Tennis Court', 15, 'Aft', PS, ''],
      ['El Loco Fresh', 15, 'Aft', PS, ''],
      ['Crown Lounge', 15, 'Aft', PS, 'n'],
      ['Video Arcade', 15, 'Aft', YZ, 'n'],
      ['Social100 (Ages 13-17)', 15, 'Aft', YZ, ''],
      ["Chef's Table", 15, 'Aft', PS, 'p'],
      // Deck 16: sports deck aft, Solarium Bar forward (the mid bar is a Lime & Coconut)
      ['FlowRider', 16, 'Aft', PS, ''],
      ['Wipe Out Bar', 16, 'Aft', PS, ''],
      ['The Ultimate Abyss', 16, 'Aft', PS, 'n'],
      ['Zip Line', 16, 'Aft', PS, 'n'],
      ['Solarium Bar', 16, 'Fore', PS, ''],
      // Deck 17-18
      ['Coastal Kitchen', 17, 'Mid', PS, 'n'],
      ['Suite Lounge', 17, 'Mid', PS, 'n'],
      ['Suite Sun Deck', 17, 'Fore', PS, 'n'],
      ['The Perfect Storm Waterslides', 18, 'Mid', PS, 'p'],
      // Ashore
      ['Perfect Day at CocoCay', null, null, ASHORE, ''],
      // Common places that aren't schedule venues
      ['Guest Services', 5, 'Mid', RP, '', 1],
      ['Medical Center', 2, null, null, 'dpn', 1],
      ['Windjammer Marketplace', 16, 'Aft', PS, '', 1],
      ['Main Pool', 15, 'Mid', PS, '', 1],
      ['Beach Pool', 15, 'Mid', PS, '', 1],
      ['Splashaway Bay', 15, 'Mid', PS, '', 1],
      ['Solarium Bistro', 15, 'Fore', PS, '', 1]
    ],
    aliases: [
      ['Perfect Day CocoCay', 'Perfect Day at CocoCay'],
      ['Casino Royale Non-Smoking', 'Casino Royale'],
      ['Expanded Casino', 'Casino Royale'],
      ['Adventure Ocean', 'Adventure Ocean Theater'],
      ['Center Ice Rink', 'Studio B'],
      ['Studio B Ice Rink', 'Studio B'],
      ['Izumi Hibachi & Sushi', 'Izumi'],
      ['Izumi Sushi', 'Izumi'],
      ['Izumi Hibachi', 'Izumi'],
      ['On Air Club', 'On Air'],
      ['Rising Tide', 'Rising Tide Bar'],
      ["Sorrento's Pizza", "Sorrento's"],
      ['Loyalty', 'Loyalty Desk'],
      ['Crown & Anchor Member Services', 'Loyalty Desk'],
      ['Shore Excursions Desk', 'Shore Excursions'],
      ['Port Shopping', 'Port & Shopping Desk'],
      ['Vitality at Sea Spa', 'Vitality Spa'],
      ['Vitality at Sea Fitness Center', 'Fitness Center'],
      ['Focus', 'Focus Photo Gallery'],
      ['Playmakers', 'Playmakers Sports Bar & Arcade'],
      ['Playmakers Sports Bar', 'Playmakers Sports Bar & Arcade'],
      ['Dog House', 'Boardwalk Dog House'],
      ['Boardwalk Carousel', 'Carousel'],
      ['Chops Grille Steakhouse', 'Chops Grille'],
      ["Jamie's Italian", "Giovanni's Italian Kitchen"],
      ["Jamie's Italian by Jamie Oliver", "Giovanni's Italian Kitchen"],
      ["Giovanni's Italian Kitchen & Wine Bar", "Giovanni's Italian Kitchen"],
      ['Vintages', "Giovanni's Wine Bar"],
      ['Vintages Wine Bar', "Giovanni's Wine Bar"],
      ["Royal Babies & Tots Nursery", 'Nursery'],
      ['The Puzzle Break', 'Royal Escape Room'],
      ['Puzzle Break', 'Royal Escape Room'],
      ['Escape Room', 'Royal Escape Room'],
      ['EscapeU: Science Lab', 'Royal Escape Room'],
      ['Play Place', 'Play'],
      ['Babies', 'Nursery'],
      ['Arena', 'Arena & Hangouts (Ages 6-12)'],
      ['Hangout', 'Arena & Hangouts (Ages 6-12)'],
      ['Workshop', 'AO Workshop'],
      ['Teen Center', 'Social100 (Ages 13-17)'],
      ['Teen Lounge', 'Social100 (Ages 13-17)'],
      ['Social 100', 'Social100 (Ages 13-17)'],
      ["Challenger's Arcade", 'Video Arcade'],
      ['Sand Bar', 'The Lime & Coconut'],
      ['Mast Bar', 'The Lime & Coconut'],
      ['Samba Grill', 'Solarium Bistro'],
      ['American Icon', 'Main Dining Room 3'],
      ['American Icon Main Dining Room', 'Main Dining Room 3'],
      ['Grande', 'Main Dining Room 4'],
      ['Grande Main Dining Room', 'Main Dining Room 4'],
      ['Silk', 'Main Dining Room 5'],
      ['Silk Main Dining Room', 'Main Dining Room 5'],
      ['Lime & Coconut', 'The Lime & Coconut'],
      ['Ping-Pong Tables', 'Table Tennis Court'],
      ['Crown & Anchor Lounge', 'Crown Lounge'],
      ['Ultimate Abyss', 'The Ultimate Abyss'],
      ['Perfect Storm', 'The Perfect Storm Waterslides'],
      ['The Perfect Storm', 'The Perfect Storm Waterslides'],
      ['Windjammer', 'Windjammer Marketplace'],
      ['Jogging Track', 'Running Track']
    ],
    // Royal's venue codes (the schedule's venueCodes, docs/DATA_FORMAT.md), from
    // the products listing for the 2026-10-01 sailing (pulled 2026-09-27;
    // checked against the Oct 1-13 sailings on 2026-09-29). A code wins over the
    // venue's title. Left out: NVMYTIMEDINE (no fixed floor), the port PCN, and
    // WONDERBAR (a tasting with no title; Wonderland is gone).
    codes: [
      ['150CP', '150 Central Park'],
      ['ADVE', 'Adventure Ocean Theater'],
      ['AQUA_AL', 'AquaTheater'],
      ['ARTGAL', 'Art Gallery'],
      ['BBPUB0', 'Boot & Bonnet Pub'],
      ['BOLER', 'Boleros'],
      ['BRDWLK', 'Boardwalk'],
      ['BREIT', 'Breitling'],
      ['CHEF', "Chef's Table"],
      ['CARTIER', 'Cartier'],
      ['CASN', 'Casino Royale'],
      ['CENTPRK', 'Central Park'],
      ['CHOP', 'Chops Grille'],
      ['DAZZ', 'Dazzles'],
      ['FITNESS', 'Fitness Center'],
      ['FLOW', 'FlowRider'],
      ['GIOKITWINE', "Giovanni's Wine Bar"],
      ['GIOV', "Giovanni's Italian Kitchen"],
      ['HUBLOT', 'Hublot'],
      ['ICE_AL', 'Studio B'],
      ['IZUM', 'Izumi'],
      ['IZUMIHIBACHI', 'Izumi'],
      ['KIDSTHTER', 'Adventure Ocean Theater'],
      ['NXCR', 'NextCruise Office'],
      ['OMEGA', 'Omega'],
      ['ONAIR', 'On Air'],
      ['PCC', 'Perfect Day at CocoCay'],
      ['pdi', 'Perfect Day at CocoCay'],
      ['PHTGLLRY', 'Focus Photo Gallery'],
      ['PICST', 'Picture This'],
      ['POOLD', 'Pool Deck'],
      ['PRINCE', 'Prince & Greene'],
      ['PROM', 'Royal Promenade'],
      ['REGJEWELL', 'Regalia Fine Jewelry'],
      ['SAMBA', 'Solarium Bistro'],  // Samba Grill: the bistro at dinner
      ['ROCK', 'Rock Climbing Wall'],
      ['RYLTHTR', 'Royal Theater'],
      ['SCHOON', 'Schooner Bar'],
      ['SHOREXD', 'Shore Excursions'],
      ['SILK', 'Main Dining Room 5'],
      ['SOLARIUM', 'Solarium'],
      ['SOLERA', 'Solera'],
      ['SPSCRT', 'Sports Court'],
      ['TABTC', 'Table Tennis Court'],
      ['VINT', "Giovanni's Wine Bar"],  // the wine tastings, blank title (the old Vintages)
      ['VSPA', 'Vitality Spa'],
      ['casitas', 'Pool Deck'],  // rentable lounges around the pools (owner, 2026-09-27)
      ['harmony-dunes', 'Harmony Dunes'],
      ['pandora', 'Pandora'],
      ['regalia-watches-', 'Regalia Watches'],
      ['roberto-coin-boutique', 'Roberto Coin Boutique'],
      ['royal-escape-room', 'Royal Escape Room'],
      ['LIMEANDCOCONUT0', 'The Lime & Coconut'],
      ['MADR4', 'Main Dining Room 4'],
      ['casino-royale-smoke-free-at-sea', 'Casino Royale'],
      ['social100', 'Social100 (Ages 13-17)']
    ],
    // Names for the reminder alert, which keeps 17 bytes of each venue name
    // (docs/WATCH_PROTOCOL.md, Alerts). Longer names without one are cut.
    short: [
      ['Main Dining Room 3', 'Main Dining 3'],
      ['Main Dining Room 4', 'Main Dining 4'],
      ['Main Dining Room 5', 'Main Dining 5'],
      ['Playmakers Sports Bar & Arcade', 'Playmakers'],
      ['The Perfect Storm Waterslides', 'Perfect Storm'],
      ['Arena & Hangouts (Ages 6-12)', 'Arena & Hangouts'],
      ['Social100 (Ages 13-17)', 'Social100'],
      ['Adventure Ocean Theater', 'Ocean Theater'],
      ['Roberto Coin Boutique', 'Roberto Coin'],
      ['Port & Shopping Desk', 'Port & Shopping'],
      ['Regalia Fine Jewelry', 'Regalia Jewelry'],
      ['Focus Photo Gallery', 'Focus Photo'],
      ["Giovanni's Italian Kitchen", "Giovanni's"],
      ["Giovanni's Wine Bar", "Giovanni's Wine"],
      ['Rock Climbing Wall', 'Climbing Wall'],
      ['Table Tennis Court', 'Table Tennis'],
      ['The Ultimate Abyss', 'Ultimate Abyss'],
      ['The Lime & Coconut', 'Lime & Coconut'],
      ['Windjammer Marketplace', 'Windjammer'],
      ['Perfect Day at CocoCay', 'CocoCay']
    ]
  },
  EX: {
    // From Royal's Explorer of the Seas deck plans (sail dates Apr 23, 2026 -
    // Apr 16, 2027, profile 2372), read on Nov 28, 2026. Names follow the
    // labels on those plans (HM names where both ships have the same kind of
    // room); other likely schedule names are aliases and are guesses until a
    // real Explorer schedule is seen. Positions are measured against the two
    // elevator banks (ship map data). Explorer's schedule venue codes aren't
    // known yet. Areas outside the Promenade, spa, pools and youth decks are
    // our own grouping and flagged to check.
    venues: [
      // Deck 2
      ['Loyalty Desk', 2, 'Fore', RP, 'n'],
      // Deck 3
      ['The Palace Theatre', [3, 4], 'Fore', EP, 'n'],
      ['Studio B', 3, 'Mid', EP, 'n'],
      ['RCTV', 3, 'Mid', EP, 'n', 1],
      ['Focus Photo Gallery', 3, 'Mid', EP, 'n'],
      ['Main Dining Room 3', 3, 'Aft', RP, 'n'],
      ['Sapphire Dining Room', [3, 4, 5], 'Aft', RP, 'n'],
      // Deck 4
      ['Casino Royale', 4, 'Mid', EP, 'n'],
      ['Schooner Bar', 4, 'Mid', EP, 'n'],
      ['Casino Bar', 4, 'Mid', EP, ''],
      ['Port & Shopping Desk', 4, 'Mid', EP, ''],
      ["Giovanni's Table", 4, 'Mid', EP, 'n'],
      ['Centrum', 4, 'Mid', EP, 'n', 1],
      ['The Tavern', 4, 'Mid', EP, 'n'],
      ['Art Gallery', 4, 'Mid', EP, 'n'],
      ['Main Dining Room 4', 4, 'Aft', RP, 'n'],
      ["Chef's Table", 4, 'Aft', RP, ''],
      // Deck 5: the Royal Promenade, with the observation deck at the bow
      ['Observation Deck', 5, 'Fore', null, 'n'],
      ['Outdoor Deck', 5, 'Fore', null, 'n', 1],
      ['Star Lounge', 5, 'Fore', EP, 'n'],
      ['Conference Room', 5, 'Fore', EP, ''],
      ['Cafe Promenade', 5, 'Mid', RP, ''],
      ['Royal Promenade', 5, 'Mid', RP, ''],
      ['Sugar Beach', 5, 'Mid', RP, ''],
      ['Regalia Luxury Watches', 5, 'Mid', RP, ''],
      ['The Collection', 5, 'Mid', RP, ''],
      ['Fashion District', 5, 'Mid', RP, ''],
      ['Solera', 5, 'Mid', RP, ''],
      ['Port Merchants', 5, 'Mid', RP, ''],
      ['Crown & Kettle Pub', 5, 'Mid', RP, ''],
      ['Promenade Shops', 5, 'Mid', RP, ''],
      ['Shore Excursions', 5, 'Mid', RP, ''],
      ['RC Online', 5, 'Mid', RP, '', 1],
      ['R Bar', 5, 'Mid', RP, ''],
      ['Guest Services', 5, 'Mid', RP, '', 1],
      ['Main Dining Room 5', 5, 'Aft', RP, 'n'],
      // Decks 6-9, over the aft elevator lobby
      ['NextCruise Office', 6, 'Aft', RP, 'n'],
      ['Library', 7, 'Aft', null, 'n', 1],
      ['Concierge Club', 9, 'Aft', null, 'n'],
      // Deck 11: spa forward, pools, dining aft
      ['Fitness Center', 11, 'Fore', VS, ''],
      ['Solarium', 11, 'Mid', PS, ''],
      ['Solarium Bar', 11, 'Mid', PS, ''],
      ['Pool Bar', 11, 'Mid', PS, ''],
      ['Tide & Trail', 11, 'Mid', PS, ''],
      ['Arctic Zone Ice Cream', 11, 'Aft', PS, ''],
      ['Plaza Bar', 11, 'Aft', PS, ''],
      ['Pool Deck', 11, 'Mid', PS, 'p'],
      ['Main Pool', 11, 'Mid', PS, '', 1],
      ['Outdoor Screen', 11, 'Mid', PS, ''],
      ['Chops Grille', 11, 'Aft', PS, 'n'],
      ['Windjammer Marketplace', 11, 'Aft', PS, '', 1],
      // Deck 12
      ['Vitality Spa', 12, 'Fore', VS, ''],
      ['Sky Bar', 12, 'Mid', PS, ''],
      ['Running Track', 12, 'Mid', PS, ''],
      ['Video Arcade', 12, 'Aft', YZ, ''],
      ['Optix Teen Disco', 12, 'Aft', YZ, ''],
      ['Adventure Ocean', 12, 'Aft', YZ, ''],
      ['Johnny Rockets', 12, 'Aft', PS, 'n'],
      ['Table Tennis Court', 12, 'Aft', YZ, ''],
      ['Outdoor Youth Area', 12, 'Aft', YZ, ''],
      // Deck 13: sports deck
      ['Rock Climbing Wall', 13, 'Aft', PS, ''],
      ['Sports Court', 13, 'Aft', PS, ''],
      ['Explorer Dunes', 13, 'Aft', PS, ''],
      ['The Perfect Storm Waterslides', 13, 'Aft', PS, ''],
      ['FlowRider', 13, 'Aft', PS, ''],
      // Deck 14-15
      ["Dizzy's", 14, 'Mid', null, 'pn'],
      ['Viking Crown Lounge', 14, 'Aft', null, 'n'],
      ['Izumi', 14, 'Aft', null, 'n'],
      ['Crown Lounge', 14, 'Aft', null, 'n'],
      ['Skylight Chapel', 15, 'Aft', null, 'dpn'],
      // Ashore
      ['Perfect Day at CocoCay', null, null, ASHORE, '']
    ],
    aliases: [
      ['Perfect Day CocoCay', 'Perfect Day at CocoCay'],
      ['Palace Theatre', 'The Palace Theatre'],
      ['Palace Theater', 'The Palace Theatre'],
      ['The Palace Theater', 'The Palace Theatre'],
      ['Theatre', 'The Palace Theatre'],
      ['Center Ice Rink', 'Studio B'],
      ['Studio B Ice Rink', 'Studio B'],
      ['Ice Rink', 'Studio B'],
      ['Focus', 'Focus Photo Gallery'],
      ['Photo Gallery', 'Focus Photo Gallery'],
      ['Sapphire', 'Sapphire Dining Room'],
      ['Sapphire Main Dining Room', 'Sapphire Dining Room'],
      ['Main Dining Room', 'Sapphire Dining Room'],
      ['Casino Royale Non-Smoking', 'Casino Royale'],
      ['Expanded Casino', 'Casino Royale'],
      ['Casino', 'Casino Royale'],
      ['Schooner', 'Schooner Bar'],
      ["Giovanni's", "Giovanni's Table"],
      ["Giovanni's Italian Kitchen", "Giovanni's Table"],
      ['Tavern', 'The Tavern'],
      ['The Star Lounge', 'Star Lounge'],
      ['Connoisseur Club', 'Conference Room'],
      ['Connoisseur Cigar Club', 'Conference Room'],
      ['Cafe Promenade Coffee', 'Cafe Promenade'],
      ['Ice Cream Parlor', 'Sugar Beach'],
      ["Ben & Jerry's", 'Sugar Beach'],
      ['Ice Cream', 'Arctic Zone Ice Cream'],
      ['Artic Zone Ice Cream', 'Arctic Zone Ice Cream'],
      ['Regalia Watches', 'Regalia Luxury Watches'],
      ['Ping-Pong Tables', 'Table Tennis Court'],
      ['Casino Royale Bar', 'Casino Bar'],
      ['Port Shopping', 'Port & Shopping Desk'],
      ['Crown & Kettle', 'Crown & Kettle Pub'],
      ['Royal Promenade Shops', 'Promenade Shops'],
      ['Royal Shops', 'Promenade Shops'],
      ['General Store', 'Promenade Shops'],
      ['Shore Excursions Desk', 'Shore Excursions'],
      ['Crown & Anchor Member Services', 'Loyalty Desk'],
      ['Loyalty', 'Loyalty Desk'],
      ['Next Cruise', 'NextCruise Office'],
      ['NextCruise', 'NextCruise Office'],
      ['Library & Card Room', 'Library'],
      ['VOOM Internet Desk', 'RC Online'],
      ['VOOM Internet Assistance', 'RC Online'],
      ['Concierge Lounge', 'Concierge Club'],
      ['Vitality at Sea Fitness Center', 'Fitness Center'],
      ['Vitality Fitness Center', 'Fitness Center'],
      ['Vitality at Sea Spa', 'Vitality Spa'],
      ['Spa', 'Vitality Spa'],
      ['Sea Trek', 'Tide & Trail'],
      ['Sea Trek Dive Shop', 'Tide & Trail'],
      ['Tide and Trail', 'Tide & Trail'],
      ['Outdoor Movie Screen', 'Outdoor Screen'],
      ['Chops Grille Steakhouse', 'Chops Grille'],
      ['Windjammer', 'Windjammer Marketplace'],
      ['Windjammer Cafe', 'Windjammer Marketplace'],
      ['Jogging Track', 'Running Track'],
      ['Arcade', 'Video Arcade'],
      ["Challenger's Arcade", 'Video Arcade'],
      ['Optix', 'Optix Teen Disco'],
      ['Teen Disco', 'Optix Teen Disco'],
      ['Teen Lounge', 'Optix Teen Disco'],
      ['Johnny Rockets Express', 'Johnny Rockets'],
      ['Climbing Wall', 'Rock Climbing Wall'],
      ['Explorer Dunes Mini Golf', 'Explorer Dunes'],
      ['Mini Golf', 'Explorer Dunes'],
      ['The Perfect Storm', 'The Perfect Storm Waterslides'],
      ['Perfect Storm', 'The Perfect Storm Waterslides'],
      ["Dizzy's Jazz Lounge", "Dizzy's"],
      ['Viking Crown', 'Viking Crown Lounge'],
      ['Izumi Sushi', 'Izumi'],
      ['Izumi Hibachi', 'Izumi'],
      ['Izumi Hibachi & Sushi', 'Izumi'],
      ['Izumi Japanese Cuisine', 'Izumi'],
      ['Crown & Anchor Lounge', 'Crown Lounge'],
      ['Diamond Club', 'Crown Lounge'],
      ['Wedding Chapel', 'Skylight Chapel']
    ],
    // Names for the reminder alert, which keeps 17 bytes of each venue name.
    short: [
      ['The Palace Theatre', 'Palace Theatre'],
      ['Focus Photo Gallery', 'Focus Photo'],
      ['Main Dining Room 3', 'Main Dining 3'],
      ['Main Dining Room 4', 'Main Dining 4'],
      ['Main Dining Room 5', 'Main Dining 5'],
      ['Sapphire Dining Room', 'Sapphire Dining'],
      ['Crown & Kettle Pub', 'Crown & Kettle'],
      ['Arctic Zone Ice Cream', 'Arctic Zone'],
      ['Table Tennis Court', 'Table Tennis'],
      ['Regalia Luxury Watches', 'Regalia Watches'],
      ['Port & Shopping Desk', 'Port & Shopping'],
      ['Windjammer Marketplace', 'Windjammer'],
      ['Outdoor Youth Area', 'Youth Area'],
      ['Rock Climbing Wall', 'Climbing Wall'],
      ['The Perfect Storm Waterslides', 'Perfect Storm'],
      ['Viking Crown Lounge', 'Viking Crown'],
      ['Perfect Day at CocoCay', 'CocoCay']
    ]
  }
};

// The built-in table for a ship code: {venues: {name: venue}, aliases: {name:
// target}, codes: {Royal's venue code: name}}.
function builtIn(ship) {
  var src = SHIPS[ship];
  var out = {venues: {}, aliases: {}, codes: {}};
  if (!src) {
    return out;
  }
  src.venues.forEach(function(r) {
    var check = r[4] || '';
    out.venues[r[0]] = {
      name: r[0],
      decks: r[1] === null ? [] : [].concat(r[1]),
      position: r[2],
      neighborhood: r[3],
      flags: {
        deck: check.indexOf('d') !== -1,
        position: check.indexOf('p') !== -1,
        neighborhood: check.indexOf('n') !== -1
      },
      place: !!r[5]
    };
  });
  src.aliases.forEach(function(a) {
    out.aliases[a[0]] = a[1];
  });
  (src.codes || []).forEach(function(c) {
    out.codes[c[0]] = c[1];
  });
  (src.short || []).forEach(function(s) {
    out.venues[s[0]].short = s[1];
  });
  return out;
}

// Venue rules shared by the companion and the settings page, which embeds this
// function's source (config.js). So it must not use anything outside itself.
//
// The owner's edits for one ship are {venueName: over}, where over is
// {decks?, position?, neighborhood?, confirmed?: {deck, position, neighborhood}}.
// A field is only present when it differs from the built-in value, so present
// means edited. Venues not in the table are keyed by their schedule name.
function venueLib() {
  var AREAS = ['Central Park', 'Boardwalk', 'Royal Promenade', 'Pool & Sports Zone',
    'Vitality Spa & Fitness', 'Entertainment Place', 'Youth Zone'];
  var ASHORE = 'Ashore';
  var POSITIONS = ['Fore', 'Mid', 'Aft'];
  var FIELDS = ['deck', 'position', 'neighborhood'];
  var DOT = ' ' + String.fromCharCode(183) + ' ';
  var has = function(o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  // Lookup key: ignores case, accents, punctuation and spaces; "&" = "and".
  function norm(name) {
    var s = String(name || '').toLowerCase();
    if (s.normalize) {
      s = s.normalize('NFD');
    }
    return s.replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  }

  function valueKey(field) {
    return field === 'deck' ? 'decks' : field;
  }

  // The table name for a schedule venue: by Royal's venue code when the table
  // knows it, else by name, following aliases; null when it isn't in the table.
  // table: {venues: {name: venue}, aliases: {name: target}, codes?: {code: name}}.
  function lookup(table, name, code) {
    var byCode = code && table.codes && has(table.codes, code) ? table.codes[code] : null;
    if (byCode && has(table.venues, byCode)) {
      return byCode;
    }
    var key = norm(name);
    if (!key) {
      return null;
    }
    var names = Object.keys(table.venues);
    for (var i = 0; i < names.length; i++) {
      if (norm(names[i]) === key) {
        return names[i];
      }
    }
    var aliases = Object.keys(table.aliases);
    for (var j = 0; j < aliases.length; j++) {
      if (norm(aliases[j]) === key) {
        var target = norm(table.aliases[aliases[j]]);
        for (var k = 0; k < names.length; k++) {
          if (norm(names[k]) === target) {
            return names[k];
          }
        }
      }
    }
    return null;
  }

  // A schedule's venue names, one per sched.venues entry, and the code the
  // table knows for each name: {names: [...], codes: {name: code}}. A blank
  // title takes its code's table name (the wine tasting's VINT is Vintages).
  // Events use these names everywhere, star keys included, so the phone and the
  // settings page must both get them from here.
  function scheduleVenues(table, sched) {
    var codes = (sched && sched.venueCodes) || [];
    var out = {names: [], codes: {}};
    ((sched && sched.venues) || []).forEach(function(n, i) {
      var code = codes[i] || null;
      var known = code && table.codes && has(table.codes, code) && has(table.venues, table.codes[code]);
      var name = n || (known ? table.codes[code] : '');
      out.names.push(name);
      if (name && known && !has(out.codes, name)) {
        out.codes[name] = code;
      }
    });
    return out;
  }

  // One venue as the owner sees it: built-in values with their edits applied.
  // base: the built-in venue or null. Adds, per field: edited, check (flagged,
  // not edited, not confirmed) and confirmed.
  function resolve(name, base, over) {
    over = over || {};
    var conf = over.confirmed || {};
    var v = {name: name, builtIn: base || null, place: !!(base && base.place),
             edited: {}, check: {}, confirmed: {}};
    FIELDS.forEach(function(f) {
      var k = valueKey(f);
      var mine = has(over, k);
      v[k] = mine ? over[k] : base ? base[k] : (f === 'deck' ? [] : null);
      v.edited[f] = mine;
      v.confirmed[f] = !!conf[f];
      v.check[f] = !mine && !!(base && base.flags[f]) && !conf[f];
    });
    v.isEdited = FIELDS.some(function(f) { return v.edited[f]; });
    v.blank = !base && !v.isEdited;
    v.toCheck = v.blank || FIELDS.some(function(f) { return v.check[f]; });
    return v;
  }

  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // Sets one field of `over` (changed in place); a value equal to the built-in
  // one removes the edit. Ashore has no deck or position; leaving Ashore puts
  // the built-in deck and position back when they were cleared for it.
  function setField(over, base, field, value) {
    var k = valueKey(field);
    if (field === 'deck') {
      value = (value || []).filter(function(d, i, a) { return d >= 1 && a.indexOf(d) === i; })
        .sort(function(a, b) { return a - b; });
    }
    var builtInValue = base ? base[k] : (field === 'deck' ? [] : null);
    if (same(value, builtInValue)) {
      delete over[k];
    } else {
      over[k] = value;
    }
    if (field === 'neighborhood') {
      if (value === ASHORE) {
        setField(over, base, 'deck', []);
        setField(over, base, 'position', null);
      } else if (has(over, 'decks') && !over.decks.length) {
        delete over.decks;
        delete over.position;
      }
    }
    return over;
  }

  // Reset: back to the built-in value, and its flag unless it was confirmed.
  function resetField(over, base, field) {
    if (field === 'neighborhood') {
      return setField(over, base, field, base ? base.neighborhood : null);
    }
    delete over[valueKey(field)];
    return over;
  }

  // "Looks right": clears the check without changing the value.
  function confirm(over, field) {
    over.confirmed = over.confirmed || {};
    over.confirmed[field] = true;
    return over;
  }

  // Every venue the owner can look at: the table, schedule venues missing from
  // it, and venues they added that the schedule no longer lists. Sorted by name.
  // codes: {schedule name: code} (scheduleVenues), so a name the table knows only
  // by its code isn't listed as missing.
  function entries(table, overrides, schedNames, codes) {
    overrides = overrides || {};
    var out = [];
    var seen = {};
    function add(name, base) {
      var key = norm(name);
      if (!key || seen[key]) {
        return;
      }
      seen[key] = true;
      out.push(resolve(name, base, has(overrides, name) ? overrides[name] : null));
    }
    Object.keys(table.venues).forEach(function(n) { add(n, table.venues[n]); });
    codes = codes || {};
    (schedNames || []).concat(Object.keys(overrides)).forEach(function(n) {
      if (n && !lookup(table, n, has(codes, n) ? codes[n] : null)) {
        add(n, null);
      }
    });
    return out.sort(function(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  }

  // Numbers for the Cruise card.
  function counts(list) {
    return {
      venues: list.length,
      toCheck: list.filter(function(v) { return v.toCheck; }).length,
      edited: list.filter(function(v) { return v.isEdited; }).length
    };
  }

  // "3-5", or "3, 5" when they aren't next to each other.
  function deckList(decks) {
    var run = decks.every(function(d, i) { return !i || d === decks[i - 1] + 1; });
    return run && decks.length > 1 ? decks[0] + '-' + decks[decks.length - 1] : decks.join(', ');
  }

  function deckText(decks) {
    return (decks.length > 1 ? 'Decks ' : 'Deck ') + deckList(decks);
  }

  // The entrance deck nearest to `from` (a deck number, or null when it isn't
  // known). Null when the venue has no deck or `from` is unknown and the venue
  // has more than one entrance. On a tie, the lower deck (walking down is easier).
  function nearestDeck(decks, from) {
    if (!decks || !decks.length) {
      return null;
    }
    if (decks.length === 1) {
      return decks[0];
    }
    if (from === null || from === undefined) {
      return null;
    }
    var best = decks[0];
    decks.forEach(function(d) {
      if (Math.abs(d - from) < Math.abs(best - from)) {
        best = d;
      }
    });
    return best;
  }

  // The cabin deck from the Me tab's free-text Deck field: its first number
  // ("Deck 9" -> 9). Null when there is none.
  function cabinDeck(text) {
    var m = /\d+/.exec(String(text || ''));
    var n = m ? +m[0] : 0;
    return n >= 1 && n <= 20 ? n : null;
  }

  // The watch's lines for a venue (docs/DESIGN.md §7.2): loc is
  // "Deck 4 · Mid", "Decks 3-5 · Fore" (no cabin deck), "Ashore" or null (no
  // deck); rel is {dir: 1 up, -1 down, 0 same deck, text} or null (no cabin deck).
  function watchLines(v, cabin) {
    if (v.neighborhood === ASHORE) {
      return {loc: 'Ashore', rel: null};
    }
    if (!v.decks.length) {
      return {loc: null, rel: null};
    }
    var deck = nearestDeck(v.decks, cabin);
    var loc = (deck === null ? deckText(v.decks) : 'Deck ' + deck) + (v.position ? DOT + v.position : '');
    if (cabin === null || cabin === undefined) {
      return {loc: loc, rel: null};
    }
    var diff = deck - cabin;
    var n = Math.abs(diff);
    return {loc: loc, rel: {dir: diff > 0 ? 1 : diff < 0 ? -1 : 0,
                            text: n ? n + (n === 1 ? ' deck' : ' decks') + ' from cabin' : 'On your cabin deck'}};
  }

  var POS_RANK = {Fore: 0, Mid: 1, Aft: 2};
  function posRank(v) {
    return has(POS_RANK, v.position) ? POS_RANK[v.position] : 3;
  }

  // The list's sub-line under a venue name.
  function subLine(v, mode) {
    if (v.blank) {
      return 'Not in the table yet';
    }
    if (v.neighborhood === ASHORE) {
      return 'Ashore' + DOT + 'no deck';
    }
    var bits = mode === 'deck' ? [v.position, v.neighborhood] :
      [v.decks.length ? deckText(v.decks) : 'No deck yet', v.position];
    return bits.filter(Boolean).join(DOT) || 'No area yet';
  }

  // The list's groups, [{title, rows: [venue]}]. mode 'area': Needs details,
  // the seven neighborhoods, Other places, Ashore. mode 'deck': Needs details,
  // each deck (a venue shows under every entrance deck), No deck, Ashore.
  function groups(list, mode) {
    var byKey = {};
    var keys = [];
    function put(key, v) {
      if (!byKey[key]) {
        byKey[key] = [];
        keys.push(key);
      }
      byKey[key].push(v);
    }
    list.forEach(function(v) {
      if (v.blank) {
        put('_blank', v);
      } else if (v.neighborhood === ASHORE) {
        put('_ashore', v);
      } else if (mode === 'deck') {
        if (!v.decks.length) {
          put('_none', v);
        }
        v.decks.forEach(function(d) { put(d, v); });
      } else {
        put(AREAS.indexOf(v.neighborhood) !== -1 ? v.neighborhood : '_none', v);
      }
    });
    function order(k) {
      return k === '_blank' ? -1 : k === '_none' ? 1000 : k === '_ashore' ? 1001 :
        mode === 'deck' ? +k : AREAS.indexOf(k);
    }
    return keys.sort(function(a, b) { return order(a) - order(b); }).map(function(k) {
      var rows = byKey[k].slice().sort(function(a, b) {
        var d = mode === 'deck' ? 0 : (a.decks[0] || 99) - (b.decks[0] || 99);
        return d || posRank(a) - posRank(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      });
      var title = k === '_blank' ? 'Needs details' : k === '_ashore' ? ASHORE :
        k === '_none' ? (mode === 'deck' ? 'No deck' : 'Other places') : mode === 'deck' ? 'Deck ' + k : k;
      return {title: title, rows: rows};
    });
  }

  // Venues to check, in the list's Area order (the Review button's queue).
  function reviewQueue(list) {
    var out = [];
    groups(list.filter(function(v) { return v.toCheck; }), 'area').forEach(function(g) {
      g.rows.forEach(function(v) { out.push(v.name); });
    });
    return out;
  }

  // Place names to offer while someone types a location (custom events). A name
  // matches when what's typed starts it, starts one of its words, or is inside
  // it (punctuation, case and "&"/"and" ignored, like lookup). Best matches
  // first; the exact name already typed isn't offered back.
  function suggest(names, typed, limit) {
    var key = norm(typed);
    if (!key) {
      return [];
    }
    var seen = {};
    var ranked = [];
    (names || []).forEach(function(name) {
      var n = norm(name);
      if (!n || n === key || has(seen, n)) {
        return;
      }
      seen[n] = 1;
      var rank = -1;
      if (n.indexOf(key) === 0) {
        rank = 0;
      } else {
        var starts = String(name).toLowerCase().split(/[^a-z0-9]+/);
        for (var i = 0; i < starts.length && rank < 0; i++) {
          if (norm(starts.slice(i).join(' ')).indexOf(key) === 0) {
            rank = 1;
          }
        }
        if (rank < 0 && n.indexOf(key) > 0) {
          rank = 2;
        }
      }
      if (rank >= 0) {
        ranked.push({name: name, rank: rank});
      }
    });
    ranked.sort(function(a, b) {
      return a.rank - b.rank || a.name.length - b.name.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    });
    return ranked.slice(0, limit || 6).map(function(r) { return r.name; });
  }

  return {
    AREAS: AREAS, ASHORE: ASHORE, POSITIONS: POSITIONS, FIELDS: FIELDS,
    suggest: suggest, norm: norm, lookup: lookup, resolve: resolve, setField: setField, resetField: resetField,
    scheduleVenues: scheduleVenues, confirm: confirm, entries: entries, counts: counts, deckList: deckList, deckText: deckText,
    nearestDeck: nearestDeck, cabinDeck: cabinDeck, watchLines: watchLines, subLine: subLine,
    groups: groups, reviewQueue: reviewQueue
  };
}

var lib = venueLib();

// The owner's edits as returned by the settings page, checked. Null when they
// aren't an object.
function cleanOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  var own = function(o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var out = {};
  Object.keys(raw).slice(0, 300).forEach(function(name) {
    var o = raw[name];
    if (!name.trim() || name.length > 64 || name === '__proto__' || !o || typeof o !== 'object') {
      return;
    }
    var c = {};
    if (Array.isArray(o.decks)) {
      c.decks = o.decks.filter(function(d, i, a) {
        return typeof d === 'number' && d % 1 === 0 && d >= 1 && d <= 20 && a.indexOf(d) === i;
      }).sort(function(a, b) { return a - b; }).slice(0, 6);
    }
    if (own(o, 'position') && (o.position === null || lib.POSITIONS.indexOf(o.position) !== -1)) {
      c.position = o.position;
    }
    if (own(o, 'neighborhood') && (o.neighborhood === null || o.neighborhood === ASHORE ||
                                   AREAS.indexOf(o.neighborhood) !== -1)) {
      c.neighborhood = o.neighborhood;
    }
    if (o.confirmed && typeof o.confirmed === 'object') {
      var conf = {};
      lib.FIELDS.forEach(function(f) {
        if (o.confirmed[f] === true) {
          conf[f] = true;
        }
      });
      if (Object.keys(conf).length) {
        c.confirmed = conf;
      }
    }
    if (Object.keys(c).length) {
      out[name] = c;
    }
  });
  return out;
}

// Where a venue is, as the watch gets it (docs/WATCH_PROTOCOL.md, Packed
// events). The phone makes every decision (table, owner edits, which entrance,
// how far from the cabin); the watch only formats the numbers.
//   deck: the entrance deck to use (the one nearest the cabin), 0 = none known
//   deckTo: several entrances and no cabin deck: deck..deckTo, else 0
//   pos: 0 none, 1 Fore, 2 Mid, 3 Aft
//   ashore: true for Ashore (no deck)
//   rel: deck - cabin deck, or null when the cabin deck isn't known
var NOWHERE = {deck: 0, deckTo: 0, pos: 0, ashore: false, rel: null};

function watchWhere(v, cabin) {
  if (v.neighborhood === ASHORE) {
    return {deck: 0, deckTo: 0, pos: 0, ashore: true, rel: null};
  }
  if (!v.decks.length) {
    return NOWHERE;
  }
  var deck = lib.nearestDeck(v.decks, cabin);
  var pos = lib.POSITIONS.indexOf(v.position) + 1;
  if (deck === null) {
    return {deck: v.decks[0], deckTo: v.decks[v.decks.length - 1], pos: pos, ashore: false, rel: null};
  }
  return {deck: deck, deckTo: 0, pos: pos, ashore: false, rel: cabin === null ? null : deck - cabin};
}

// "From" directions on a reminder (docs/DESIGN.md §8.1): how to get to a
// venue from the one the user is at just before.
var FROM_NONE = 0;   // directions from the cabin (watchWhere)
var FROM_ROUTE = 1;  // "From Royal Theater:" / "↓1 deck · Fore → Mid"
var FROM_SAME_VENUE = 2;
var FROM_SAME_AREA = 3;  // same neighborhood, deck and position: "Same area · Deck 5"

// The entrance pair nearest to each other: [from deck, to deck]. On a tie, the
// lower destination deck, then the lower starting deck.
function nearestPair(fromDecks, toDecks) {
  var best = null;
  fromDecks.forEach(function(f) {
    toDecks.forEach(function(t) {
      var d = Math.abs(t - f);
      if (!best || d < best.d || (d === best.d && (t < best.t || (t === best.t && f < best.f)))) {
        best = {d: d, f: f, t: t};
      }
    });
  });
  return [best.f, best.t];
}

// Venue answers for one ship with the owner's edits for it. cabinText is the Me
// tab's Deck field. Names are as in the schedule or a personal entry.
//   where(name): watchWhere(), relative to the cabin
//   short(name): the name for the reminder alert (the table's short name, if any)
//   route(fromName, name): null when there are no "From" directions (either
//     venue unknown, Ashore or missing), else {kind: FROM_*, fromPos (0-3),
//     where: the venue's watchWhere() relative to the previous venue (deck is
//     the entrance nearest to it, rel the decks between them)}
// codes: {schedule name: Royal's venue code} (scheduleVenues), tried first.
function venueFinder(shipCode, overrides, cabinText, codes) {
  var table = builtIn(shipCode);
  var own = function(o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  overrides = overrides || {};
  codes = codes || {};
  var cabin = lib.cabinDeck(cabinText);
  var cache = {};

  function venue(name) {
    if (!own(cache, name)) {
      var tableName = lib.lookup(table, name, own(codes, name) ? codes[name] : null);
      var key = tableName || name;
      var base = tableName ? table.venues[tableName] : null;
      var v = lib.resolve(key, base, own(overrides, key) ? overrides[key] : null);
      v.short = (base && base.short) || name;
      v.where = watchWhere(v, cabin);
      cache[name] = v;
    }
    return cache[name];
  }

  function onBoard(v) {
    return v.neighborhood !== ASHORE && v.decks.length > 0;
  }

  return {
    // The venue as the table and the owner's edits have it (lib.resolve), with
    // `short` and `where`.
    entry: venue,
    where: function(name) {
      return name ? venue(name).where : NOWHERE;
    },
    short: function(name) {
      return name ? venue(name).short : '';
    },
    route: function(fromName, name) {
      if (!fromName || !name) {
        return null;
      }
      var from = venue(fromName);
      var to = venue(name);
      if (!onBoard(from) || !onBoard(to)) {
        return null;
      }
      var pair = nearestPair(from.decks, to.decks);
      var fromPos = lib.POSITIONS.indexOf(from.position) + 1;
      var toPos = lib.POSITIONS.indexOf(to.position) + 1;
      var kind = FROM_ROUTE;
      if (lib.norm(from.name) === lib.norm(to.name)) {
        kind = FROM_SAME_VENUE;
      } else if (from.neighborhood && from.neighborhood === to.neighborhood && pair[0] === pair[1] &&
                 (!fromPos || !toPos || fromPos === toPos)) {
        kind = FROM_SAME_AREA;
      }
      return {kind: kind, fromPos: fromPos,
              where: {deck: pair[1], deckTo: 0, pos: toPos, ashore: false, rel: pair[1] - pair[0]}};
    }
  };
}

// A function from a venue name to its watchWhere() (see venueFinder).
function whereFinder(shipCode, overrides, cabinText, codes) {
  return venueFinder(shipCode, overrides, cabinText, codes).where;
}

// A bundle's schedule venue names and codes (lib.scheduleVenues).
function scheduleVenues(bundle) {
  var ship = (bundle && bundle.ship && bundle.ship.code) || '';
  return lib.scheduleVenues(builtIn(ship), bundle && bundle.schedule);
}

// venueFinder for a bundle's ship with the owner's settings and the schedule's
// venue codes.
function bundleFinder(bundle, settings) {
  settings = settings || {};
  var ship = (bundle && bundle.ship && bundle.ship.code) || '';
  return venueFinder(ship, (settings.venues || {})[ship], (settings.me || {}).deck, scheduleVenues(bundle).codes);
}

module.exports = {
  AREAS: AREAS,
  ASHORE: ASHORE,
  NOWHERE: NOWHERE,
  FROM_NONE: FROM_NONE,
  FROM_ROUTE: FROM_ROUTE,
  FROM_SAME_VENUE: FROM_SAME_VENUE,
  FROM_SAME_AREA: FROM_SAME_AREA,
  watchWhere: watchWhere,
  whereFinder: whereFinder,
  venueFinder: venueFinder,
  bundleFinder: bundleFinder,
  scheduleVenues: scheduleVenues,
  builtIn: builtIn,
  venueLib: venueLib,
  lib: lib,
  nearestDeck: lib.nearestDeck,
  cabinDeck: lib.cabinDeck,
  cleanOverrides: cleanOverrides
};
