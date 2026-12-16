# Test checklist 1.7.9 (long voice notes, next event at a venue)

Watch + phone (PebbleKit JS or the Android app serving the watch). Logging on (Settings > Watch). Needs a cruise with a published schedule.

## Long voice notes
1. Hold Select on Home. Say "Note" and then speak for 20-30 seconds (a few sentences, roughly 300-500 characters).
2. The card says `Note in the log` and shows the start of what was heard.
3. Export the log. The `note  ... NOTE:` line holds the whole thing, not cut at about 150-250 characters. (Expect it to end only if you spoke past about 1,000 characters, or the system's dictation stopped listening.)
4. Check a short note ("note the buffet line was long") still logs normally, and "bug report ..." too.
5. If the note still stops early, the log's `voice` line shows `heard "..."` for that turn: say where the words ended.

## Next event at a venue
6. Hold Select, say "What is the next event in the Royal Theater". The card reads `NEXT AT ROYAL THEATER` with the next time and title, then `THEN` and `AND` rows when there are more today.
7. Try "What's next at the Schooner Bar" and "What's on in Studio B tonight". Same shape. During a running event the label is `NOW AT ...`.
8. Select on the card opens the route to that venue.
9. After the last event of the day: `Nothing more today`.
10. A name it doesn't know ("next event in the Zorblax lounge"): `No place "..."` and a TRY row.
11. "How do I get to the Royal Theater" and "where is dinner" still behave as before.
12. Export the log: each turn shows `fixed venue next <venue>` in its `voice` line.
