# Test checklist: voice matching and notes (1.7.8)

Phone-side only (no watch change). Each item is checked from the exported log
(Settings > Watch > Export log): look at the `voice` and `note` lines.

1. Say "Directions to the Windjammer" three ways: normal, "Wind Jimmer", "Vanda Jammer".
   Pass: each `voice` line shows `ROUTE B=Windjammer Marketplace`.
2. Say "Directions to Polaros" (Boleros).
   Pass: `ROUTE B=Boleros`.
3. Say "Directions to the polar bear".
   Pass: `NO_MATCH no_place`, and the watch card shows `DID YOU MEAN  Solarium Bar?` with no route offered.
4. Say "Directions to the spot" (nothing close).
   Pass: `NO_MATCH no_place` and the usual `TRY` row, no `DID YOU MEAN`.
5. Say "Note for later the buffet line was long".
   Pass: a `note` line `NOTE: for later ...` (or "the buffet line was long") and `note saved`.
6. Say "Make a note that the pool deck door sticks".
   Pass: `NOTE: the pool deck door sticks`.
7. Say a long sentence ending with the word "note", e.g. "We also need to make these longer note".
   Pass: `NOTE: we also need to make these longer`, not NO_MATCH.
8. Say "How do I get to the theater" (no note word).
   Pass: normal `ROUTE`, no `note` line.
