// The settings page, built on the phone and opened as a data: URL so it works
// with no internet (docs/DESIGN.md §12). Screens: Cruise, Days, Filters,
// Events and Me, with Help under Me (docs/DESIGN.md §12.7).
//
// The page returns its result through `return_to` (the emulator tooling adds
// it) or the phone app's pebblejs://close# URL:
//   {action: 'save' | 'download' | 'download-login', me, theme, reminderLead, reserveAlertAt,
//    days: {date: {offset, buffer, allAboard, shift, warn, edit} | null}, showFeatured, alwaysHints, hiddenCats,
//    androidServes (Help > Android app serves the watch),
//    ageFilters: [adult, young, family] (the Ages switches turned on),
//    shipSides: {ship, all, decks, confirmed} (Help > Port and starboard, mapped ships only),
//    stars: {starKey: true | false} (changes only), starTimes: {starKey: ms} (when
//    each was made), personal: [{title, venue, date, time, minutes}],
//    download: {ship: {code, name}, sailDate}, bundle, ships,
//    login: {email, password} (download-login only; the phone script passes it to
//           the sign-in and nothing keeps it, docs/DESIGN.md §12.2),
//    venues: {ship, overrides} (all venue edits for that ship, only when changed),
//    usage: {on, label, clear} (Me > Usage log),
//    backupAt: ms (Share my plan > Copy, only when copied during this visit; the Backup saved check),
//    voiceTest: text (Help > Try a voice phrase; the phone answers it for the next open),
//    testAlerts: true | false (Me > Test alerts, only when the switch was flipped),
//    mapCheck: {ship, clear, notes: {id: {answer, deck, pos, side, note, place} | null},
//               added: [{place, deck, pos, side, note}]} (Me > Map check, mapped ships only)}

var venues = require('./venues');
var slice = require('./slice');
var cabins = require('./cabins');
var share = require('./share');
var log = require('./log');

var CSS = [
  ':root{--primary:#006A6A;--on-primary:#FFFFFF;--primary-container:#9CF1F0;--on-primary-container:#002020;',
  '--secondary-container:#CCE8E7;--on-secondary-container:#051F1F;--warning-container:#FFDDB5;--on-warning-container:#2A1700;',
  '--surface:#F4FBFA;--surface-low:#EFF5F4;--surface-container:#E9EFEE;--surface-high:#E3E9E9;',
  '--on-surface:#161D1D;--on-surface-variant:#3F4948;--outline:#6F7979;--error:#BA1A1A;',
  '--tertiary-container:#D3E4FF;--on-tertiary-container:#001C38}',
  '*{box-sizing:border-box}',
  'html,body{margin:0;background:var(--surface);color:var(--on-surface);',
  'font-family:"Roboto Flex",Roboto,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:16px;line-height:1.4;',
  '-webkit-text-size-adjust:100%}',
  'header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;padding:12px 16px;background:var(--surface)}',
  'header h1{flex:1;margin:0;font-size:22px;font-weight:500}',
  'main{padding:4px 16px 112px;max-width:560px;margin:0 auto}',
  '.screen{display:none}.screen.active{display:block}',
  '.card{background:var(--surface-container);border-radius:28px;padding:20px;margin:0 0 12px}',
  '.card.hero{background:var(--primary-container);color:var(--on-primary-container)}',
  '.card.warn{background:var(--warning-container);color:var(--on-warning-container)}',
  '.card h2{margin:0 0 4px;font-size:18px;font-weight:600}',
  '.card p{margin:4px 0}',
  '.muted{color:var(--on-surface-variant);font-size:14px}',
  '.hero .muted{color:var(--on-primary-container);opacity:.8}',
  '.rows{margin-top:12px}',
  '.row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid rgba(0,0,0,.08)}',
  '.row span:last-child{font-weight:600;text-align:right}',
  '.moved{color:var(--on-warning-container);background:var(--warning-container);border-radius:6px;padding:0 6px;white-space:nowrap;',
  'font-weight:600}',
  '.chg{padding:8px 0;border-top:1px solid rgba(0,0,0,.08)}.chg b{display:block}.chg span{font-size:14px}',
  '.chip{display:inline-block;padding:2px 10px;border-radius:8px;background:var(--warning-container);',
  'color:var(--on-warning-container);font-size:14px;font-weight:600}',
  '.chip.ok{background:var(--secondary-container);color:var(--on-secondary-container);margin-left:6px}',
  '.rhead{font-size:13px;font-weight:700;letter-spacing:.4px;color:var(--on-surface-variant)}',
  '.card.ready.done{background:var(--primary-container);color:var(--on-primary-container)}',
  '.ready.done .rhead,.ready.done .rcheck span{color:inherit;opacity:.8}',
  '.rcheck{display:flex;gap:12px;align-items:flex-start;margin-top:12px}',
  '.rcheck svg{width:24px;height:24px;flex:none}.rcheck b{display:block;font-weight:600}',
  '.rcheck span{display:block;font-size:14px;color:var(--on-surface-variant)}',
  '.rcheck .tick{fill:none;stroke:var(--primary);stroke-width:3;stroke-linecap:round;stroke-linejoin:round}',
  '.rcheck.todo{background:var(--warning-container);color:var(--on-warning-container);border-radius:16px;padding:12px}',
  '.rcheck.todo span{color:inherit}.rcheck.todo svg{fill:currentColor}.rcheck .resbtn{margin-top:8px}',
  '.gap{margin:2px 0 6px;padding:2px 16px;font-size:13px;color:var(--on-surface-variant);border-left:3px solid var(--outline)}',
  '.notice{display:flex;gap:12px;align-items:flex-start;background:var(--warning-container);',
  'color:var(--on-warning-container);border-radius:16px;padding:12px 16px;margin:0 0 8px;font-size:14px}',
  '.notice svg{width:20px;height:20px;flex:none;margin-top:1px;fill:var(--on-warning-container)}',
  'label{display:block;margin:14px 0 6px;font-size:14px;font-weight:600;color:var(--on-surface-variant)}',
  'input,select,textarea{width:100%;font:inherit;color:var(--on-surface);background:var(--surface);',
  'border:1px solid var(--outline);border-radius:12px;padding:12px 14px;min-height:48px}',
  'input:focus,select:focus,textarea:focus{outline:2px solid var(--primary);outline-offset:-1px;border-color:var(--primary)}',
  'textarea{min-height:120px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px}',
  '.sug{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 0}',
  '.sug:empty{display:none}',
  '.sug button{min-height:40px;padding:6px 14px;border-radius:20px;background:var(--secondary-container);',
  'color:var(--on-secondary-container);font:inherit;font-size:14px}',
  '.help{margin:6px 2px 0;font-size:13px;color:var(--on-surface-variant)}',
  '.help.error{color:var(--error);font-weight:600}.help.ok{color:var(--primary);font-weight:600}',
  '.flab{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:14px 0 6px}.flab label{margin:0}',
  '.fsrc{padding:0 8px;border:1px solid var(--outline);border-radius:8px;font-size:12px;font-weight:600;',
  'color:var(--on-surface-variant);line-height:22px;white-space:nowrap}',
  '.fsrc.edit{border-color:var(--warning-container);background:var(--warning-container);color:var(--on-warning-container);',
  'font-weight:700}',
  '.fkept{margin:6px 2px 0;font-size:13px;',
  'color:var(--on-surface-variant)}',
  '.fkept span{display:block}.fkept button{display:block;background:none;padding:0;min-height:32px;color:var(--primary);font-size:13px;font-weight:600}',
  'button{font:inherit;cursor:pointer;border:0}',
  '.pill{min-height:48px;padding:0 24px;border-radius:999px;font-weight:600;font-size:16px}',
  '.pill.filled{background:var(--primary);color:var(--on-primary)}',
  '.pill.tonal{background:var(--secondary-container);color:var(--on-secondary-container)}',
  '.pill:disabled{opacity:.38;cursor:default}',
  '.pill.wide{width:100%;margin-top:16px}',
  '.seg{display:flex;gap:2px;margin-top:4px}',
  '.seg button{flex:1;min-height:48px;border-radius:8px;background:var(--surface-high);color:var(--on-surface);font-weight:600}',
  '.seg button:first-child{border-radius:999px 8px 8px 999px}.seg button:last-child{border-radius:8px 999px 999px 8px}',
  '.seg button[aria-pressed=true]{background:var(--primary);color:var(--on-primary)}',
  'details summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center}',
  'details summary::-webkit-details-marker{display:none}',
  'details summary:after{content:"";width:10px;height:10px;border-right:2px solid;border-bottom:2px solid;',
  'transform:rotate(45deg);margin:0 6px 4px}',
  'details[open] summary:after{transform:rotate(-135deg);margin-bottom:-4px}',
  'nav{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:center;gap:8px;',
  'padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:var(--surface-low)}',
  'nav button{flex:0 1 160px;display:flex;flex-direction:column;align-items:center;gap:4px;background:none;',
  'color:var(--on-surface-variant);font-size:13px;font-weight:600;padding:0}',
  'nav .ind{display:flex;align-items:center;justify-content:center;width:64px;height:32px;border-radius:999px}',
  'nav button.active{color:var(--on-surface)}nav button.active .ind{background:var(--secondary-container)}',
  'nav svg{width:24px;height:24px;fill:currentColor}',
  '.day{background:var(--surface-low);border-radius:20px;margin:0 0 8px}',
  '.day.open{background:var(--surface-container);border-radius:28px;box-shadow:inset 0 0 0 2px var(--primary)}',
  '.day-head{display:flex;width:100%;align-items:center;gap:12px;padding:14px 20px;background:none;color:inherit;',
  'text-align:left;min-height:64px}',
  '.day-head .t{flex:1;min-width:0}.day-head b{display:block;font-size:16px;font-weight:600}',
  '.day.open .day-head b{font-size:20px;font-weight:700}',
  '.day-head svg{width:20px;height:20px;flex:none;fill:var(--on-surface-variant);transition:transform .2s}',
  '.day.open .day-head svg{transform:rotate(90deg)}',
  '.day-body{padding:0 20px 20px}.day-body>label:first-child{margin-top:0}',
  '.stepper{display:flex;align-items:center;gap:12px}',
  '.stepper button{width:48px;height:48px;flex:none;border-radius:24px;border:1px solid var(--outline);',
  'background:transparent;font-size:24px;color:var(--on-surface)}',
  '.stepper output{flex:1;text-align:center;font-size:20px;font-weight:700}',
  '.result{background:var(--primary);color:var(--on-primary);border-radius:16px;padding:12px 16px;margin-top:16px}',
  '.result small{display:block;font-size:13px;font-weight:600;letter-spacing:.4px;opacity:.9}',
  '.result strong{display:block;font-size:20px}.result span{display:block;font-size:14px;opacity:.9}',
  '.times{display:flex;gap:12px}.times>div{flex:1;min-width:0}',
  '.edit{margin-top:16px;padding-top:4px;border-top:1px solid rgba(0,0,0,.08)}',
  '.textbtn{background:none;color:var(--primary);font-weight:600;min-height:48px;padding:0}',
  '.switch-row{display:flex;align-items:center;gap:16px}.switch-row .t{flex:1;min-width:0}',
  '.switch-row b{display:block;font-size:16px;font-weight:600}',
  '.switch{flex:none;position:relative;width:52px;height:32px;border-radius:16px;padding:0;',
  'background:var(--surface-high);box-shadow:inset 0 0 0 2px var(--outline)}',
  '.switch:after{content:"";position:absolute;left:8px;top:8px;width:16px;height:16px;border-radius:8px;',
  'background:var(--outline);transition:all .15s}',
  '.switch[aria-checked=true]{background:var(--primary);box-shadow:none}',
  '.switch[aria-checked=true]:after{left:24px;top:4px;width:24px;height:24px;border-radius:12px;background:var(--on-primary)}',
  '.cats{background:var(--surface-low);border-radius:28px;padding:6px 0;margin:0 0 12px}',
  '.cat{margin:0 6px;border-radius:24px}.cat.open{background:var(--surface-high)}',
  '.cat .switch-row{padding:8px 14px}',
  '.cat-name{display:block;width:100%;background:none;color:inherit;text-align:left;padding:4px 0;min-height:44px}',
  '.chips{display:flex;flex-wrap:wrap;gap:8px;padding:0 14px 14px}',
  '.fchip{min-height:36px;padding:0 12px;border-radius:10px;font-size:14px;font-weight:500;',
  'background:transparent;color:var(--on-surface-variant);box-shadow:inset 0 0 0 1px var(--outline)}',
  '.fchip[aria-pressed=true]{background:var(--secondary-container);color:var(--on-secondary-container);',
  'font-weight:600;box-shadow:none}',
  '.fchip:disabled{opacity:.38}',
  '.search{display:flex;align-items:center;gap:10px;height:52px;border-radius:26px;background:var(--surface-high);',
  'padding:0 18px;margin:0}',
  '.search svg{width:20px;height:20px;flex:none;fill:none;stroke:var(--on-surface-variant);stroke-width:2;',
  'stroke-linecap:round}',
  '.search input{border:0;background:transparent;padding:0;min-height:0;height:48px;flex:1}',
  '.search input:focus{outline:none}',
  '#evSearch::-webkit-search-cancel-button{display:none}',
  '.sclear{width:44px;height:44px;flex:none;margin-right:-10px;background:transparent;display:flex;',
  'align-items:center;justify-content:center}.search .sclear svg{width:18px;height:18px;stroke-width:2.4}',
  '.sres{padding-top:8px}.scount{margin:0 4px 4px;font-size:13px;color:var(--on-surface-variant)}',
  '.dhead{margin:0 4px;padding:10px 0 6px;font-size:13px;font-weight:700;letter-spacing:.4px;',
  'color:var(--on-surface-variant)}',
  '.ev-list button.ev{width:100%;background:none;color:inherit;text-align:left;min-height:56px}',
  '.ev-list .t>.muted{display:block}.ev-list .t>.bchip{margin-right:6px}',
  '.meta{display:block;overflow:hidden;color:var(--on-surface-variant);font-size:14px}',
  '.mrow{display:flex;flex-wrap:wrap;margin-left:-14px}',
  '.mi{white-space:nowrap}',
  '.mi::before{content:"\u00b7";display:inline-block;width:14px;text-align:center;',
  'color:var(--on-surface-variant);font-weight:400}',
  '.ftag{display:inline-block;padding:0 6px;border-radius:6px;background:var(--warning-container);',
  'color:var(--on-warning-container);font-weight:700;font-size:12px;line-height:18px;vertical-align:1px}',
  '.bchip.pe{background:var(--tertiary-container);color:var(--on-tertiary-container)}',
  '.daychips{display:flex;gap:8px;overflow-x:auto;margin:0 -16px;padding:10px 16px 12px}',
  '.daychips .fchip{flex:none}',
  '.mine{background:var(--tertiary-container);color:var(--on-tertiary-container);border-radius:28px;',
  'padding:14px 20px;margin:0 0 12px}',
  '.mine .muted{color:#33475F}',
  '.mine-head{display:flex;justify-content:space-between;align-items:center;min-height:36px}',
  '.mine-head small{font-size:13px;font-weight:700;letter-spacing:.4px}',
  '.addbtn{min-height:36px;padding:0 14px;border-radius:18px;background:#4B607C;color:#FFFFFF;font-weight:700;font-size:14px}',
  '.ev-list{background:var(--surface-low);border-radius:28px;padding:6px 0;margin:0 0 12px}',
  '.ev{display:flex;gap:14px;align-items:flex-start;padding:6px 8px 6px 20px}',
  '.ev .tm{width:56px;flex:none;font-weight:600;color:var(--on-surface-variant);padding-top:1px}',
  '.ev .t{flex:1;min-width:0}.ev b{display:block;font-weight:600}',
  '.notesbtn{display:block;background:none;padding:0;margin-top:4px;font:inherit;font-size:14px;font-weight:600;',
  'color:var(--primary);text-align:left}.notes{margin:4px 0 0;padding-left:18px;font-size:14px;line-height:19px;',
  'color:var(--on-surface-variant)}',
  '.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}',
  '.schip.clash{display:inline-flex;align-items:center;gap:6px;background:var(--warning-container);',
  'color:var(--on-warning-container)}.schip.clash svg{width:6px;height:14px;flex:none}',
  '.res{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px}',
  '.schip.need{display:inline-flex;align-items:center;background:var(--warning-container);',
  'color:var(--on-warning-container)}',
  '.schip.done{display:inline-flex;align-items:center;gap:4px;background:var(--primary-container);',
  'color:var(--on-primary-container)}',
  '.resbtn{min-height:40px;padding:0 16px;border-radius:20px;background:var(--secondary-container);',
  'color:var(--on-secondary-container);font-size:14px;font-weight:600;display:inline-flex;align-items:center;gap:6px}',
  '.schip.done svg,.resbtn svg{fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;',
  'stroke-linejoin:round;flex:none}.resbtn svg{width:16px;height:16px}.schip.done svg{width:14px;height:14px}',
  '.res .textbtn{min-height:40px;padding:0 12px;font-size:14px}.res .note{font-size:12px}',
  '.fyb{background:var(--primary-container);color:var(--on-primary-container);border-radius:28px;',
  'padding:14px 20px;margin:0 0 12px}.fyb .muted{color:inherit;opacity:.8}',
  '.fyb .ev{padding:8px 0;align-items:flex-start}.fyb .ev .tm{color:inherit;font-weight:700}',
  '.fyb .ev .muted{display:block;font-size:14px}.fyb .note{font-size:12px;margin:4px 0 0}',
  '.bchip{display:inline-flex;align-items:center;gap:4px;min-height:26px;padding:0 10px;margin-top:4px;',
  'border-radius:8px;background:var(--primary);color:var(--on-primary);font-size:13px;font-weight:700}',
  '.bchip svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;',
  'stroke-linejoin:round;flex:none}',
  '.booked{background:var(--surface-low);border-radius:28px;padding:12px 20px 8px;margin:0 0 12px}',
  '.booked .mine-head small{color:var(--on-surface-variant)}',
  '.bk{padding:10px 0;border-top:1px solid var(--surface-high)}.bk:first-of-type{border-top:0}',
  '.bk b{display:block;font-weight:600}.bk .sess{display:flex;gap:8px;align-items:center;margin-top:6px}',
  '.bk select{flex:1;min-width:0;min-height:40px;margin:0}',
  '.bk .rm{width:40px;height:40px;flex:none;border-radius:20px;background:transparent;color:var(--on-surface-variant);',
  'font-size:20px;line-height:1}',
  '.booked .textbtn{min-height:40px;font-size:14px}',
  '.xs{display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid var(--surface-high)}',
  '.xs .tm{width:52px;flex:none;font-weight:700;font-size:14px}.xs .t{flex:1;min-width:0}',
  '.xs .t b{display:block;font-weight:600}.xs .t .muted,.xs .t .meta{display:block;font-size:13px}',
  '.xpick{display:inline-flex;align-items:center;gap:4px;flex:none;min-height:40px;padding:0 12px;border-radius:8px;',
  'border:1px solid var(--outline);background:transparent;color:var(--primary);font:inherit;font-size:13px;font-weight:700}',
  '.xpick.on{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}',
  '.xpick svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}',
  '.mine .ev{width:100%;padding:8px 0;background:none;color:inherit;text-align:left;min-height:48px}',
  '.mine .ev .tm{color:inherit;font-weight:700}',
  '.star{width:48px;height:48px;flex:none;border-radius:24px;background:transparent;margin-top:-10px;',
  'color:var(--on-surface-variant);display:flex;align-items:center;justify-content:center}',
  '.star svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round}',
  '.star[aria-pressed=true]{border-radius:16px;background:var(--warning-container);color:#8B5000}',
  '.star[aria-pressed=true] svg{fill:currentColor}',
  '.form-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:16px}',
  'code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px}',
  '[hidden]{display:none!important}',
  '.ttl{flex:1;min-width:0}.ttl small{display:block;font-size:12px;font-weight:600;color:var(--on-surface-variant)}',
  '.ttl small:empty{display:none}',
  '.iconbtn{width:48px;height:48px;flex:none;border-radius:24px;background:none;color:var(--on-surface);display:flex;',
  'align-items:center;justify-content:center;margin:0 -8px 0 -12px}',
  '.iconbtn svg,.vicon svg,.fab svg,.pill svg,.vrow>svg,.badge svg{fill:none;stroke:currentColor;stroke-width:2;',
  'stroke-linecap:round;stroke-linejoin:round}',
  '.iconbtn svg,.vicon svg{width:24px;height:24px}',
  '.vhead{display:flex;align-items:center;gap:14px}.vhead h2{margin:0}',
  '.vicon{width:48px;height:48px;flex:none;border-radius:24px;background:var(--primary-container);',
  'color:var(--on-primary-container);display:flex;align-items:center;justify-content:center}',
  '.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:16px 0 4px}',
  '.stat{border-radius:16px;padding:10px 12px;background:var(--surface-high)}',
  '.stat b{display:block;font-size:22px;font-weight:600;line-height:1.2}',
  '.stat span{font-size:12px;color:var(--on-surface-variant)}',
  '.stat.out{background:none;box-shadow:inset 0 0 0 1px var(--outline)}',
  '.stat.warn{background:var(--warning-container);color:var(--on-warning-container)}.stat.warn span{color:inherit}',
  '.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}',
  '.textbtn.pad{padding:0 16px}',
  '.vtools{display:flex;flex-direction:column;gap:10px;margin:0 0 16px}',
  '.vchips{display:flex;gap:8px;flex-wrap:wrap}',
  '.groupby{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--on-surface-variant)}',
  '.seg.small{margin:0;gap:2px}.seg.small button{flex:none;min-height:36px;padding:0 16px;font-size:14px}',
  '.seg.small button:first-child{border-radius:18px 6px 6px 18px}',
  '.seg.small button:last-child{border-radius:6px 18px 18px 6px}',
  '#vList{padding-bottom:72px}',
  '.vgroup{margin:0 0 16px}.vgh{display:flex;justify-content:space-between;align-items:baseline;padding:0 8px 6px}',
  '.vgh h3{margin:0;font-size:14px;font-weight:600;color:var(--primary)}',
  '.vgh span{font-size:12px;color:var(--on-surface-variant)}',
  '.vbox{background:var(--surface-low);border-radius:20px;overflow:hidden}',
  '.vrow{display:flex;width:100%;align-items:center;gap:12px;min-height:60px;padding:8px 12px 8px 16px;',
  'background:none;color:inherit;text-align:left;border-top:1px solid var(--surface-high)}',
  '.vrow:first-child{border-top:0}.vrow .t{flex:1;min-width:0}.vrow b{display:block;font-weight:500}',
  '.vrow .muted{font-size:13px}.vrow>svg{width:20px;height:20px;flex:none;color:var(--outline)}',
  '.badge{flex:none;height:26px;padding:0 10px;border-radius:13px;font-size:12px;font-weight:600;display:flex;',
  'align-items:center;gap:4px}.badge svg{width:14px;height:14px;stroke-width:2.4}',
  '.badge.check{box-shadow:inset 0 0 0 1px var(--outline);color:var(--on-surface-variant)}',
  '.badge.edited{background:var(--warning-container);color:var(--on-warning-container)}',
  '.badge.add{background:var(--surface-high);color:var(--on-surface-variant)}',
  '.empty{padding:32px 16px;text-align:center;color:var(--on-surface-variant);font-size:14px}',
  '.fab{position:fixed;z-index:3;right:16px;bottom:calc(96px + env(safe-area-inset-bottom));height:56px;',
  'padding:0 20px;border-radius:18px;background:var(--primary-container);color:var(--on-primary-container);',
  'font-weight:600;font-size:15px;display:flex;align-items:center;gap:10px;box-shadow:0 2px 6px rgba(0,0,0,.18)}',
  '.fab svg{width:22px;height:22px}',
  '.card.fcard{background:var(--surface-low);padding:18px 20px}',
  '.fhead{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px}',
  '.fhead b{font-size:16px;font-weight:600}.fhead span{font-size:12px;color:var(--on-surface-variant)}',
  '.vstep{margin-bottom:8px}.vstep button{border:0;background:var(--secondary-container);',
  'color:var(--on-secondary-container)}',
  '.vstep input{flex:1;width:0;height:56px;text-align:center;font-size:24px;font-weight:600;background:transparent}',
  '.vstep input.edited{background:var(--warning-container);color:var(--on-warning-container);',
  'border-color:var(--warning-container)}',
  '.vstep .xbtn{width:40px;background:none;color:var(--on-surface-variant);font-size:26px}',
  '.seg button.edited[aria-pressed=true],.fchip.edited[aria-pressed=true]{background:var(--warning-container);',
  'color:var(--on-warning-container)}',
  '.achips{display:flex;flex-wrap:wrap;gap:8px}.achips .fchip{min-height:40px;padding:0 14px;font-weight:600}',
  '.fstat{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:10px 0 0;min-height:40px}',
  'p.fstat{min-height:0;font-size:12px;color:var(--on-surface-variant)}',
  '.fstat .textbtn{flex:none;white-space:nowrap;padding:0 4px}',
  '.schip{min-height:28px;padding:4px 10px;border-radius:14px;font-size:12px;font-weight:600;line-height:1.3}',
  '.schip.edited{background:var(--warning-container);color:var(--on-warning-container)}',
  '.schip.check,.schip.hid{box-shadow:inset 0 0 0 1px var(--outline);color:var(--on-surface-variant)}',
  '.wprev{background:#161D1D;color:#FFFFFF;border-radius:28px;padding:16px 20px;margin:0 0 12px}',
  '.wprev small{display:block;font-size:12px;font-weight:600;color:#9CF1F0;letter-spacing:.5px;margin-bottom:4px}',
  '.wprev b,.wprev span{display:block;font-family:"Roboto Condensed","Arial Narrow",sans-serif;font-weight:700}',
  '.wprev b{font-size:18px}.wprev span{font-size:15px;color:#AAAAAA}',
  '.wprev svg{width:6px;height:11px;margin-right:3px;fill:none;stroke:currentColor;stroke-width:3.2;',
  'stroke-linecap:round;stroke-linejoin:round}',
  '.wprev .note{font-family:inherit;font-weight:400;font-size:13px}',
  '.editbar{display:none;position:fixed;left:0;right:0;bottom:0;align-items:center;justify-content:space-between;',
  'gap:8px;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:var(--surface-container)}',
  'body.editing nav{display:none}body.editing #vBar{display:flex}',
  'body.importing nav{display:none}body.importing #pBar{display:flex}',
  '.pill.big{min-height:56px;padding:0 22px;border-radius:28px;display:flex;align-items:center;gap:8px}',
  '.pill.big svg{width:20px;height:20px;stroke-width:2.4}',
  '.vlink{background:none;padding:0;font:inherit;color:var(--primary);font-weight:600;text-align:left}',
  '.linkcard{display:flex;align-items:center;gap:14px;width:100%;text-align:left;color:inherit;font:inherit}',
  '.linkcard .t{flex:1;min-width:0}.linkcard h2{margin:0}',
  '.linkcard>svg{width:24px;height:24px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;',
  'stroke-linejoin:round}',
  '.card h3{margin:16px 0 0;font-size:15px;font-weight:600}',
  '.keys .row{justify-content:flex-start}.keys .row b{flex:none;width:104px;font-weight:600}',
  '.keys .row span:last-child{flex:1;font-weight:400;text-align:left}',
  '.vcmds .chg span{display:block;color:var(--on-surface-variant)}',
  '.notes{margin:8px 0 0;padding-left:20px}.notes li{margin:6px 0}',
  '.deckchips{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.deckchips .fchip{min-width:48px}',
  '.mch{margin:18px 0 2px;font-size:14px;font-weight:600;color:var(--on-surface-variant)}',
  '.mc{border-top:1px solid rgba(0,0,0,.08);padding:10px 0}',
  '.mc summary{gap:12px;min-height:48px}.mc summary .t{flex:1;min-width:0}',
  '.mc summary b{display:block;font-weight:600}.mc summary .schip{flex:none}',
  '.mc .src{margin:8px 0 0;font-size:14px}.mc .src b{font-weight:600}',
  '.mc .seg.ans button{font-size:13px;padding:0 4px}',
  '.mcw{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.mcw select{width:auto;min-width:96px}',
  '.mcw .seg.small{margin:0}',
  '.shead{font-size:13px;font-weight:700;letter-spacing:.4px;color:var(--on-surface-variant)}',
  '.sbox{background:var(--surface);border-radius:16px;padding:12px 14px;margin-top:14px;font-size:14px}',
  '.sbox div{margin:2px 0}',
  '.check{display:flex;align-items:flex-start;gap:12px;min-height:44px;margin:14px 0 0;font-size:15px;font-weight:400;',
  'color:var(--on-surface)}.check input{width:20px;height:20px;min-height:0;margin:2px 0 0;padding:0;flex:none;',
  'accent-color:var(--primary)}.check small{display:block;font-size:13px;color:var(--on-surface-variant)}',
  '.irow{padding:12px 0;border-top:1px solid rgba(0,0,0,.08)}.irow b{display:block;font-weight:600}',
  '.irow>span{display:block;font-size:14px;color:var(--on-surface-variant);margin-bottom:8px}',
  '.irow .seg.small button[aria-pressed=true]:before{content:"\\2713  "}',
  '.igroup{margin:18px 0 0}'
].join('');

var BACK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';
var NEXT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
var HELP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>' +
  '<path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/></svg>';

// Help > Watch buttons: [screen, [[button, what it does]]]. Keep in step with the
// watch's click handlers (src/c/*_window.c) whenever a control changes.
var HELP_KEYS = [
  ['Home', [['Up', 'My info'], ['Down', 'Today'], ['Select', 'Route to the next event, when its venue is on board'],
            ['Hold Select', 'Ask by voice (with the phone away on a port day: On board?)'],
            ['Hold Up', 'Next demo screen (only while the watch shows the demo)'], ['Back', 'Exit']]],
  ['Morning summary', [['Any button', 'On to Home'],
                       ['Up, Down', 'On to My info or Today, when it opened with the app']]],
  ['Today', [['Up, Down', 'Move'], ['Select', 'Event details'],
             ['Hold Select', 'Star or unstar (the watch warns of a clash)'], ['Back', 'Home']]],
  ['Event details', [['Hold Select', 'Star or unstar'],
                     ['Select', 'Mark reserved, or not (starred events that need a reservation)']]],
  ['My info', [['Up, Down', 'Pick the summary or Ship directory'], ['Select', 'Open it']]],
  ['Ship directory', [['Up, Down', 'Move, or scroll a place page'], ['Select', 'Open; on a place page, its route'],
                      ['Hold Select', 'On a place page: the route to its closest restroom'],
                      ['Select on Flag a map problem', 'Save a map note for Me > Map check (last row of a place page)']]],
  ['Route', [['Up, Down', 'Scroll a long route'], ['Select', 'Try again when the phone was away'],
             ['Hold Select', 'Ask by voice']]],
  ['Ask (voice)', [['Select', 'What the hint says: open the route, keep where you are, or set on board'],
                   ['Hold Select', 'Ask again'], ['Up, Down', 'Scroll a long answer'], ['Back', 'Close']]],
  ['Alerts', [['Select', 'Home'], ['Back', 'Close (back to what you were doing)']]],
  ['Schedule change', [['Up, Down', 'Previous or next change'], ['Select, Back', 'Close']]]
];

var HELP_NOTES = [
  'Download your sailing and its schedule before you sail, while you have internet. After that, everything ' +
    'works at sea with no internet.',
  'The watch\'s day changes at 4:00 am ship time, so a late show after midnight still counts as the evening ' +
    'before.',
  'Routes start at your stateroom, or at a starred event or your own entry that is on now or ended less than ' +
    '15 minutes before. They go back to the stateroom by themselves.',
  'Say <b>I\'m at</b> a place or cabin number and routes start there for 90 minutes, until your next starred ' +
    'event or entry starts, or until 4:00 am. <b>Forget where I am</b> ends it sooner. Restrooms, bars, ' +
    'elevators and decks can\'t be a start: they\'re in many spots.',
  'Every distance and route is approximate: the ship map is measured from Royal\'s deck plans, not surveyed. ' +
    'Follow the ship\'s signs where they disagree.',
  '<b>Spot approximate</b> on a place page means the deck plans don\'t show that venue, so its spot is a rough ' +
    'guess from its deck and fore/mid/aft.',
  'Routes don\'t say port or starboard until the sides have been checked on board; they say ' +
    '<b>Cross the ship</b> instead.',
  'Place pages and routes are worked out on the phone, so keep it nearby (Bluetooth only, no internet needed). ' +
    'The schedule, stars and alerts work without it.'
];

// Help > Voice commands: [group, [[what to say, what it does]]]. Only what the
// phone answers today (src/pkjs/voicecard.js fixed commands, then the matcher in
// voice.js); keep in step with them and docs/DESIGN.md §11.
var HELP_VOICE = [
  ['Going places', [
    ['How do I get to the Windjammer?', 'The route from where routes start now. Also <b>Take me to</b> or ' +
      '<b>Where is</b> a place.'],
    ['From the Solarium to Studio B', 'The route from the first place, for this route only.'],
    ['Take me to my cabin', 'The route to your stateroom, from a starred event on now or where you said you are.'],
    ['Take me to the dining room', 'Your main dining room (Me tab). Groups, such as the elevators, go to the ' +
      'nearest one.']]],
  ['Closest', [
    ['Closest restroom', 'From where routes start now. Also <b>Restroom near the theater</b> or <b>Closest ' +
      'restroom on deck 5</b>.'],
    ['Closest bar', 'The nearest bar. <b>Closest coffee</b> works the same way.'],
    ['I\'m hungry', 'Cafe Promenade, open 24 hours.']]],
  ['Where you are', [
    ['I\'m at the Solarium', 'Routes start there for 90 minutes. Also <b>I\'m in cabin</b> and its number, ' +
      'or <b>I\'m at my cabin</b>. Add a question: <b>I\'m at the Solarium, how do I get to Studio B?</b>'],
    ['Forget where I am', 'Routes start at your stateroom or a starred event again.']]],
  ['Your cruise', [
    ['I\'m on board', 'On a port or embark day: all-aboard alerts off for today. <b>I\'m ashore</b> turns ' +
      'them back on.'],
    ['When do we leave?', 'Today\'s port, departure and all-aboard times.'],
    ['What\'s tomorrow?', 'Tomorrow\'s port, arrival and all-aboard times.'],
    ['Where\'s my muster station?', 'Your muster station (Me tab), with its route when it\'s on the map.']]]
];

var HELP_HTML = [
  '<section class="screen" id="help">',
  '<div class="card switch-row"><span class="t"><b>Always show button hints</b>',
  '<span class="muted">Label the watch\'s buttons on Home every time Royal Pebble opens, not just the ',
  'first 3 times</span></span>',
  '<button class="switch" role="switch" id="hints" aria-label="Always show button hints"></button></div>',
  '<div class="card switch-row"><span class="t"><b>Android app serves the watch</b>',
  '<span class="muted">Only with the Royal Pebble Android app installed and its App serves the watch switch ',
  'on. This page then stops sending the watch anything: the watch gets its schedule, directory, routes and ',
  'voice answers from the app, using the app\'s cruise data</span></span>',
  '<button class="switch" role="switch" id="androidServes" aria-label="Android app serves the watch"></button></div>',
  '<div class="card keys"><h2>Watch buttons</h2>',
  HELP_KEYS.map(function(k) {
    return '<h3>' + k[0] + '</h3><div class="rows">' + k[1].map(function(r) {
      return '<div class="row"><b>' + r[0] + '</b><span>' + r[1] + '</span></div>';
    }).join('') + '</div>';
  }).join(''),
  '</div>',
  '<div class="card"><h2>Good to know</h2><ul class="notes">',
  HELP_NOTES.map(function(n) { return '<li>' + n + '</li>'; }).join(''),
  '</ul></div>',
  '<div class="card vcmds" id="voiceCmds"><h2>Voice commands</h2>',
  '<p class="muted">Hold Select on Home or a Route screen and say one of these. The watch shows what it heard ',
  'and what it matched first; Select does what the hint says, Hold Select asks again. Voice is heard on the ',
  'phone, so keep it nearby (no internet needed).</p>',
  HELP_VOICE.map(function(g) {
    return '<h3>' + g[0] + '</h3><div class="rows">' + g[1].map(function(c) {
      return '<div class="chg"><b>&ldquo;' + c[0] + '&rdquo;</b><span>' + c[1] + '</span></div>';
    }).join('') + '</div>';
  }).join(''),
  '<p class="help">Not yet: schedule questions (<b>What\'s next?</b>) and opening times. Use Today on the ',
  'watch.</p></div>',
  '<div class="card" id="placesCard"><h2>My places</h2>',
  '<p class="muted">Your own names for a cabin or a venue, so voice knows them: <b>How do I get to mom\'s cabin</b>, ',
  '<b>I\'m at mom\'s cabin</b>. Give each a name and a cabin number, or a venue name. Up to 20.</p>',
  '<div id="placesList"></div>',
  '<button class="pill tonal wide" id="placeAdd">Add a place</button>',
  '<p class="help">Say it the way you would: <b>mom\'s cabin</b> also works as <b>mom cabin</b>. Save the page to keep them.</p></div>',
  '<div class="card" id="voiceCard"><h2>Try a voice phrase</h2>',
  '<p class="muted">What the watch would show for something you say, answered by the phone with your ',
  'cruise, no watch needed. Nothing is set or opened.</p>',
  '<label for="voiceTry">Phrase</label><input id="voiceTry" maxlength="255" placeholder="How do I get to the Windjammer?">',
  '<p class="help">Save and test saves this page, and the answer shows here next time you open it.</p>',
  '<button class="pill tonal wide" id="voiceTryGo">Save and test</button>',
  '<div class="rows" id="voiceLast" hidden></div></div>',
  '<div class="card"><h2>Ships with Ship GPS</h2><ul class="notes" id="gpsShips"></ul>',
  '<p class="muted">On other ships everything else works (the schedule, alerts, the ship directory with ',
  'decks), with no walking distances or routes.</p></div>',
  '<div class="card" id="sidesCard" hidden><h2>Port and starboard</h2>',
  '<p class="muted" id="sidesIntro"></p>',
  '<div class="switch-row" style="margin-top:12px"><span class="t"><b>Sides checked on board</b>',
  '<span class="muted">Routes say port or starboard (&ldquo;Cross to port&rdquo;, &ldquo;stbd side&rdquo;)</span></span>',
  '<button class="switch" role="switch" id="sidesOk" aria-label="Sides checked on board"></button></div>',
  '<div class="switch-row" style="margin-top:12px"><span class="t"><b>Flip the whole ship</b>',
  '<span class="muted">If port and starboard are the wrong way round everywhere</span></span>',
  '<button class="switch" role="switch" id="flipAll" aria-label="Flip the whole ship"></button></div>',
  '<label>Flip single decks</label><div class="deckchips" id="flipDecks"></div>',
  '<p class="help">A deck picked here flips on top of the whole-ship switch, so with both it goes back to the ',
  'plans\' sides. For the first sailing with a new map; the map is fixed afterwards.</p></div>',
  '</section>'
].join('');

var BODY = [
  '<header><button class="iconbtn" id="back" aria-label="Back" hidden>' + BACK_SVG + '</button>',
  '<div class="ttl"><small id="subtitle"></small><h1 id="title">Cruise</h1></div>',
  '<button class="pill filled" id="save">Save</button></header>',
  '<main>',
  '<section class="screen active" id="cruise">',
  '<div id="status"></div>',
  '<div class="card" id="shareCard" hidden><div class="shead">SHARE MY PLAN</div>',
  '<p class="muted">Send your plan to a travel companion as text. They import it on their phone. ',
  'Also a backup of your choices.</p>',
  '<div class="sbox" id="shareCounts"></div>',
  '<label class="check"><input type="checkbox" id="shareCabin"><span>Include cabin details (we share a cabin)',
  '<small>Stateroom, deck, stairs, muster station and dining room</small></span></label>',
  '<div class="actions"><button class="pill filled" id="shareCopy">Share plan</button>',
  '<button class="pill tonal" id="shareImport">Import plan</button></div>',
  '<p class="help" id="shareCopied" role="status"></p></div>',
  '<div class="card"><h2>Download your sailing</h2>',
  '<p class="muted">Download before you sail, while you have internet. Royal usually publishes the ',
  'activity schedule about two weeks before sailing; download again then. Once your sailing and its ',
  'schedule are downloaded, Royal Pebble works at sea with no internet.</p>',
  '<label for="ship">Ship</label><select id="ship"></select>',
  '<label for="sailing">Sailing</label><select id="sailing"></select>',
  '<input id="sailDate" type="date" style="display:none" aria-label="Sail date">',
  '<p class="help" id="sailHelp"></p>',
  '<button class="pill filled wide" id="download">Download</button>',
  '<p class="help">The page closes and your phone downloads in the background. ',
  'Your watch updates when it is done.</p>',
  '<button class="pill tonal wide" id="loginToggle" aria-expanded="false" aria-controls="loginBox">',
  'Advanced download with your Royal login</button>',
  '<div id="loginBox" hidden>',
  '<p class="muted">Advanced download using your Royal login to pull your bookings/information automatically: ',
  'stateroom, deck, muster station, terminal time, booked excursions and purchases.</p>',
  '<label for="rcEmail">Royal Caribbean email</label>',
  '<input id="rcEmail" type="email" autocomplete="off" autocapitalize="off" spellcheck="false">',
  '<label for="rcPassword">Password</label>',
  '<input id="rcPassword" type="password" autocomplete="off" autocapitalize="off" spellcheck="false">',
  '<button class="pill filled wide" id="downloadLogin">Download with login</button>',
  '<p class="help" id="loginHelp" role="status"></p>',
  '<p class="help">Your email and password go from this page to Royal Pebble\'s phone script inside the ',
  'Pebble app, and from there only to Royal Caribbean, to sign in for this one download. Royal Pebble ',
  'doesn\'t save them, doesn\'t put them in the usage log, and never sends them anywhere else. Royal sends ',
  'back your booking details; those are saved on this phone and your watch like the rest of your cruise ',
  'data. You\'ll type your login again next time you sync if you wish to keep your data synced with ',
  'Royal\'s. This uses Royal\'s website sign-in, which Royal could change without notice; if it stops ',
  'working, use the Windows sync tool.</p></div></div>',
  '<div id="venueCard"></div>',
  '<details class="card" id="backup"><summary><h2>Backup: paste cruise data</h2></summary>',
  '<p class="muted">If Download doesn\'t work, run <code>sync.bat</code> from <code>tools/cruise-sync</code> ',
  'on a Windows PC, get the text it copies to your phone, paste it here and tap Save.</p>',
  '<textarea id="paste" placeholder="{&quot;format&quot;:&quot;cruise-watch&quot;, ...}" spellcheck="false" ',
  'autocapitalize="off" autocomplete="off"></textarea><p class="help" id="pasteHelp"></p></details>',
  '</section>',
  '<section class="screen" id="days"><div id="dayList"></div></section>',
  '<section class="screen" id="filters">',
  '<div class="card switch-row"><span class="t"><b>Royal\'s featured events</b>',
  '<span class="muted">Show on the watch\'s home when nothing starred is next</span></span>',
  '<button class="switch" role="switch" id="featured" aria-label="Royal\'s featured events"></button></div>',
  '<div class="dhead">AGES</div><div class="cats" id="ageList"></div>',
  '<p class="help">Events you star always show. The age switches never hide an event with no age listed. ',
  'Casino games are in the Casino category below.</p>',
  '<div class="dhead">COST</div><div class="cats" id="feeList"></div>',
  '<p class="help">Free activities Royal marks Fee applies, such as some fitness classes. Paid classes and ',
  'shore excursions already show only once you pick a session. Events you star always show.</p>',
  '<div class="dhead">CATEGORIES</div><div id="catList"></div>',
  '<p class="help">Hidden categories stay off the watch\'s lists. Events you star always show. Casino has ',
  'Casino Royale and casino games (slots, blackjack, poker, roulette, craps, tournaments); bingo and raffles ',
  'keep their own categories.</p>',
  '</section>',
  '<section class="screen" id="events">',
  '<label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/>',
  '<path d="M20 20l-4.5-4.5"/></svg><input type="search" id="evSearch" placeholder="Search events or venues" ',
  'aria-label="Search events or venues" autocomplete="off"><button class="sclear" id="evClear" ',
  'aria-label="Clear search" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/>',
  '</svg></button></label>',
  '<div class="daychips" id="evDays"></div><div id="evOrders"></div><div id="evMine"></div><div id="evBooked"></div><div id="evList"></div>',
  '</section>',
  '<section class="screen" id="me">',
  '<div class="card"><h2>Stateroom</h2>',
  '<div class="flab"><label for="stateroom">Stateroom number</label><span class="fsrc" id="stateroomSrc" hidden></span></div>',
  '<input id="stateroom" maxlength="10" inputmode="numeric" pattern="[0-9]*" autocomplete="off">',
  '<p class="help" id="roomHelp">Digits only.</p><div class="fkept" id="stateroomKept" hidden></div>',
  '<div class="flab"><label for="deck">Deck</label><span class="fsrc" id="deckSrc" hidden></span></div>',
  '<select id="deck"></select><div class="fkept" id="deckKept" hidden></div>',
  '<div class="flab"><label for="stairs">Nearest stairs</label><span class="fsrc" id="stairsSrc" hidden></span></div>',
  '<select id="stairs"></select><div class="fkept" id="stairsKept" hidden></div>',
  '<label>Walking distances</label><div class="seg" id="units"><button data-v="ft">Feet</button>',
  '<button data-v="m">Metres</button><button data-v="steps">Steps</button></div>',
  '<p class="help">For walking directions in the watch\'s ship directory, from your stateroom. ',
  'A step is about 0.75 m (2.5 ft).</p>',
  '<label>Closest restroom</label><div class="seg" id="restroomFor"><button data-v="">Either</button>',
  '<button data-v="m">Men\'s</button><button data-v="w">Women\'s</button></div>',
  '<p class="help">"Closest restroom" on a place page, and asking by voice, looks for this kind. Either finds the nearest of any.</p></div>',
  '<div class="card"><h2>Safety</h2>',
  '<div class="flab"><label for="muster">Muster station</label><span class="fsrc" id="musterSrc" hidden></span></div>',
  '<input id="muster" maxlength="30" placeholder="B4"><div class="fkept" id="musterKept" hidden></div></div>',
  '<div class="card"><h2>Dining</h2>',
  '<div class="flab"><label for="dining">Main dining room</label><span class="fsrc" id="diningSrc" hidden></span></div>',
  '<select id="dining"></select><div class="fkept" id="diningKept" hidden></div>',
  '<p class="help">The dining room Royal assigned your stateroom, on your SeaPass and in the Royal app. ',
  'Shown on the watch\'s My info screen.</p></div>',
  '<div class="card"><h2>Watch</h2>',
  '<label>Theme</label><div class="seg" id="theme"><button data-v="light">Light</button>',
  '<button data-v="dark">Dark</button></div>',
  '<label>Remind me before starred events</label><div class="seg" id="lead"><button data-v="5">5 min</button>',
  '<button data-v="15">15 min</button><button data-v="30">30 min</button></div>',
  '<label>Evening reminder to reserve</label><div class="seg" id="reserveAt"><button data-v="1080">6 pm</button>',
  '<button data-v="1140">7 pm</button><button data-v="1200">8 pm</button><button data-v="1260">9 pm</button>',
  '<button data-v="1320">10 pm</button></div>',
  '<p class="help">The evening before, your watch lists starred events that need a reservation and ',
  'are not marked reserved yet. Ship time.</p>',
  '<label for="clockNote">Ship clock note</label><input id="clockNote" maxlength="38" ',
  'placeholder="Ship stays on Eastern time">',
  '<p class="help">Shown on the watch\'s My info screen.</p>',
  '<div class="switch-row" style="margin-top:12px"><span class="t"><b>Test alerts</b>',
  '<span class="muted">Turns off by itself after an hour</span></span>',
  '<button class="switch" role="switch" id="testAlerts" aria-label="Test alerts"></button></div>',
  '<p class="help">Turn on and save: about 2 minutes later your watch shows a test reminder, ',
  'then a test all-aboard alert a minute after that, then a test reminder to reserve. Close the app on the watch first to check that ',
  'alerts open it by themselves. Turn off and save to stop the ones still to come.</p><p class="help" id="watchStorage"></p></div>',
  '<div class="card" id="mapCard" hidden><h2>Map check</h2>',
  '<p class="muted" id="mapIntro"></p>',
  '<div class="stats"><div class="stat"><b id="mapChecked"></b><span id="mapOf"></span></div>',
  '<div class="stat"><b id="mapFlags"></b><span>flagged on watch</span></div>',
  '<div class="stat"><b id="mapFound"></b><span>found by the app</span></div></div>',
  '<div id="mapList"></div>',
  '<button class="pill tonal wide" id="mapAdd">Add a problem</button>',
  '<button class="pill tonal wide" id="mapCopy">Copy notes</button><p class="help ok" id="mapCopied" role="status"></p>',
  '<p class="help">Notes are saved when you tap Save. Copy them after the sailing, so the map can be fixed.</p>',
  '<div class="actions"><button class="textbtn" id="mapClear">Clear notes</button></div>',
  '<p class="help" id="mapClearNote" hidden></p></div>',
  '<div class="card" id="logCard"><h2>Usage log</h2>',
  '<p class="muted">Records how Royal Pebble is used on this phone and watch, to improve the app after ',
  'the sailing. It stays on this phone until you copy it.</p>',
  '<div class="switch-row" style="margin-top:12px"><span class="t"><b>Record usage</b>',
  '<span class="muted">Stars, routes, syncs, settings and errors, with the time</span></span>',
  '<button class="switch" role="switch" id="logOn" aria-label="Record usage"></button></div>',
  '<label for="logLabel">Device label</label><input id="logLabel" maxlength="40" placeholder="Whose watch this is">',
  '<p class="help">Starts every copy of the log, so two people\'s logs don\'t get mixed up.</p>',
  '<div class="stats"><div class="stat"><b id="logCount"></b><span>entries</span></div>',
  '<div class="stat"><b id="logSize"></b><span id="logCap"></span></div>',
  '<div class="stat"><b id="logSince"></b><span>since</span></div></div>',
  '<p class="help" id="logTrim" hidden></p>',
  '<div id="logParts"></div><p class="help ok" id="logCopied" role="status"></p>',
  '<p class="help">Each part fits the phone\'s clipboard; paste them into a note or an email in order. ',
  'To paste, long-press and choose Paste: the keyboard\'s clipboard suggestion cuts long text short.</p>',
  '<div class="actions"><button class="textbtn" id="logClear">Clear log</button></div>',
  '<p class="help" id="logClearNote" hidden></p></div>',
  '<button class="card linkcard" id="openHelp"><span class="vicon">' + HELP_SVG + '</span><span class="t"><h2>Help</h2>',
  '<span class="muted">Watch buttons, how the Ship GPS works, button hints</span></span>' + NEXT_SVG + '</button>',
  '</section>',
  HELP_HTML,
  '<section class="screen" id="venues"><div class="vtools">',
  '<label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/>',
  '<path d="M20 20l-4.5-4.5"/></svg><input type="search" id="vSearch" placeholder="Search venues" ',
  'aria-label="Search venues" autocomplete="off"></label>',
  '<div class="vchips" id="vChips"></div>',
  '<div class="groupby" role="group" aria-label="Group by"><span>Group by</span><div class="seg small" id="vGroup">',
  '<button data-v="area">Area</button><button data-v="deck">Deck</button></div></div></div>',
  '<div id="vList"></div></section>',
  '<section class="screen" id="venueEdit"><div id="vEdit"></div></section>',
  '<section class="screen" id="plan">',
  '<div class="card"><h2>Paste their plan</h2>',
  '<p class="muted">Paste the whole message you were sent. Nothing changes until you choose below.</p>',
  '<label for="planPaste">Their message</label>',
  '<textarea id="planPaste" placeholder="Royal Pebble plan &middot; ..." spellcheck="false" autocapitalize="off" ',
  'autocomplete="off"></textarea><p class="help" id="planHelp" role="status"></p></div>',
  '<div id="planSum"></div><div id="planList"></div></section>',
  '</main>',
  '<button class="fab" id="vFab" hidden></button>',
  '<div class="editbar" id="pBar"><button class="textbtn pad" id="planCancel">Cancel</button>',
  '<button class="pill filled big" id="planApply">Apply</button></div>',
  '<div class="editbar" id="vBar"><button class="textbtn pad" id="vResetAll">Reset all to built-in</button>',
  '<button class="pill filled big" id="vNext"></button></div>',
  '<nav><button class="active" data-screen="cruise"><span class="ind"><svg viewBox="0 0 24 24"><path d="M20 21c-1.4 0-2.8-.5-4-1.3',
  '-2.4 1.7-5.6 1.7-8 0-1.2.8-2.6 1.3-4 1.3H2v2h2c1.4 0 2.7-.3 4-1 2.5 1.3 5.5 1.3 8 0 1.3.7 2.6 1 4 1h2v-2h-2zM3.9 19H4',
  'c1.6 0 3-.9 4-2 1 1.1 2.4 2 4 2s3-.9 4-2c1 1.1 2.4 2 4 2h.1l1.9-6.7c.1-.3.1-.5-.1-.8-.1-.2-.4-.4-.6-.4L20 10.6V6c0-1.1',
  '-.9-2-2-2h-3V1H9v3H6c-1.1 0-2 .9-2 2v4.6l-1.3.4c-.3.1-.5.2-.6.5-.1.2-.2.5-.1.8L3.9 19zM6 6h12v4l-6-2-6 2V6z"/></svg>',
  '</span>Cruise</button>',
  '<button data-screen="days"><span class="ind"><svg viewBox="0 0 24 24"><path d="M19 4h-1V2h-2v2H8V2H6v2H5c-1.1 0-2 .9',
  '-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zM7 12h5v5H7z"/></svg></span>Days</button>',
  '<button data-screen="filters"><span class="ind"><svg viewBox="0 0 24 24"><path d="M3 5h18v2H3zm3 6h12v2H6zm4 6h4v2h-4z"/>',
  '</svg></span>Filters</button>',
  '<button data-screen="events"><span class="ind"><svg viewBox="0 0 24 24"><path d="M12 17.3 18.2 21l-1.6-7L22 9.2',
  'l-7.2-.6L12 2 9.2 8.6 2 9.2 7.5 14l-1.7 7z"/></svg></span>Events</button>',
  '<button data-screen="me"><span class="ind"><svg viewBox="0 0 24 24"><path d="M12 12c2.2 0 4-1.8 4-4s-1.8-4-4-4-4 1.8',
  '-4 4 1.8 4 4 4zm0 2c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z"/></svg></span>Me</button></nav>'
].join('');

// Clashes (docs/DESIGN.md §7.4), worked out like the watch does: two
// starred events or personal entries whose times overlap. One with no length
// lasts 30 minutes; back-to-back isn't a clash. `items` are {at, minutes}, with
// `at` in minutes on one clock (null when untimed). Returns, for each item, the
// indexes of the items it clashes with, earliest first. Also runs in the page.
function findClashes(items) {
  var end = function(x) { return x.at + (x.minutes > 0 ? x.minutes : 30); };
  return items.map(function(x, i) {
    if (x.at === null) {
      return [];
    }
    return items.map(function(o, j) { return j; }).filter(function(j) {
      var o = items[j];
      return j !== i && o.at !== null && x.at < end(o) && o.at < end(x);
    }).sort(function(a, b) { return items[a].at - items[b].at; });
  });
}

// Free time (docs/DESIGN.md §12.5): the gaps of at least `min` minutes between
// timed items on one cruise day. `items` are {date, at, minutes} (`at` in
// minutes on one clock, null when untimed; no length counts as 30 minutes).
// Returns [{date, from, to}] by time, the same clock as `at`. Nothing before the
// day's first item or after its last. Also runs in the page.
function findGaps(items, min) {
  var byDate = {};
  items.forEach(function(x) {
    if (x.at !== null && x.at !== undefined) {
      (byDate[x.date] = byDate[x.date] || []).push(x);
    }
  });
  var gaps = [];
  Object.keys(byDate).forEach(function(date) {
    var list = byDate[date].sort(function(a, b) { return a.at - b.at; });
    var reach = list[0].at + (list[0].minutes > 0 ? list[0].minutes : 30);
    list.slice(1).forEach(function(x) {
      if (x.at - reach >= min) {
        gaps.push({date: date, from: reach, to: x.at});
      }
      reach = Math.max(reach, x.at + (x.minutes > 0 ? x.minutes : 30));
    });
  });
  return gaps.sort(function(a, b) { return a.from - b.from; });
}

// The extra Ready to sail checks (docs/DESIGN.md §12.2), as [{ok, title, text,
// fix, act}]; `x` has now (ms), dining, clockNote, clock {offset, changedFrom,
// changedAt} (minutes east of UTC, ms) or null, watch {at, bytes, max, cutoff,
// sailDate} or null, sailDate, generated (ms or null), alert {at, late, opened}
// or null, log {on, count}, backupAt (ms or 0). Also runs in the page.
function readyMore(x) {
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function when(ms) {
    var d = new Date(ms);
    var h = d.getHours();
    return MON[d.getMonth()] + ' ' + d.getDate() + ' ' + (h % 12 === 0 ? 12 : h % 12) + ':' +
      (d.getMinutes() < 10 ? '0' : '') + d.getMinutes() + (h < 12 ? ' AM' : ' PM');
  }
  function utc(m) {
    var a = Math.abs(m);
    return 'UTC' + (m < 0 ? '-' : '+') + (a < 600 ? '0' : '') + Math.floor(a / 60) + ':' + (a % 60 < 10 ? '0' : '') + (a % 60);
  }
  var list = [];
  var dining = (x.dining || '').trim();
  list.push(dining ? {ok: true, title: 'Dining room set', text: dining} :
    {title: 'Dining room not set', text: 'The watch shows it on My info. Set it on the Me tab.',
     fix: 'Set on Me tab', act: 'dining'});
  var note = (x.clockNote || '').trim();
  var c = x.clock;
  if (c && c.changedAt && x.now - c.changedAt < 24 * 3600 * 1000) {
    list.push({title: 'Phone clock changed', text: 'The phone moved from ' + utc(c.changedFrom) + ' to ' + utc(c.offset) +
      ' at ' + when(c.changedAt) + '. Confirm ship time against a ship clock.', fix: 'Add a ship clock note', act: 'clock'});
  } else if (note) {
    list.push({ok: true, title: 'Ship clock confirmed', text: note + (c ? ' (phone on ' + utc(c.offset) + ')' : '')});
  } else {
    list.push({title: 'Ship clock not confirmed', text: "Alerts and the all-aboard countdown follow the phone's clock. " +
      'Turn off automatic time and time zone on the phone, set it to ship time, and add a ship clock note.' +
      (c ? ' The phone is on ' + utc(c.offset) + '.' : ''), fix: 'Add a ship clock note', act: 'clock'});
  }
  var w = x.watch;
  if (w && w.sailDate === x.sailDate && (!x.generated || w.at >= x.generated)) {
    var full = w.cutoff !== undefined && w.cutoff !== null && w.cutoff !== -1;
    list.push(full ? {title: 'Watch ran out of room', text: 'Saved ' + w.bytes + ' of ' + w.max + ' bytes at ' + when(w.at) +
      ', FULL from cruise minute ' + w.cutoff + '.'} :
      {ok: true, title: 'Watch has this data', text: 'Saved ' + w.bytes + ' of ' + w.max + ' bytes at ' + when(w.at) +
        ', nothing dropped'});
  } else {
    list.push({title: "Watch hasn't confirmed this data", text: 'Open Royal Pebble on the watch with this phone nearby.'});
  }
  var a = x.alert;
  list.push(a ? {ok: true, title: 'Alerts tested', text: 'Last alert fired ' + when(a.at) + ', ' + a.late + ' s late, ' +
    (a.opened ? 'opened the app' : 'app was open')} :
    {title: 'Alerts not tested yet', text: 'Me tab, Test alerts: turn on and save, close Royal Pebble on the watch, then wait.',
     fix: 'Open Test alerts', act: 'alerts'});
  list.push(x.log && x.log.on ? {ok: true, title: 'Usage log on', text: x.log.count + ' entries'} :
    {title: 'Usage log off', text: 'Turn it on under Me, Usage log, so a problem at sea can be read afterwards.',
     fix: 'Open Usage log', act: 'log'});
  list.push(x.backupAt ? {ok: true, title: 'Backup saved', text: 'Plan copied ' + when(x.backupAt)} :
    {title: 'No backup yet', text: 'Copy your plan below and keep it in a note or message. The Android app can also save a ' +
      'reinstall kit.', fix: 'Copy plan', act: 'backup'});
  return list;
}

// Map check notes as text to copy (docs/PROJECT_BRIEF.md, "Map check"): JSON
// with the answers keyed by conflict id, then the watch flags, the problems the
// app found and the ones added. `mc` is the page's mapCheck state, `notes` the
// notes as edited on the page. Also runs in the page.
function mapExport(mc, notes, label, now) {
  function p2(n) {
    return (n < 10 ? '0' : '') + n;
  }
  function when(ms) {
    if (!ms) {
      return undefined;
    }
    var d = new Date(ms);
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' +
      p2(d.getMinutes());
  }
  function where(n) {
    var w = {};
    ['deck', 'pos', 'side'].forEach(function(k) {
      if (n[k]) {
        w[k] = n[k];
      }
    });
    return Object.keys(w).length ? w : undefined;
  }
  var out = {format: 'royal-pebble-map-notes', v: 1, ship: mc.ship, device: label || '',
             copied: when(now.getTime()), conflicts: {}, flags: [], found: [], added: []};
  var byId = {};
  notes.forEach(function(n) { byId[n.id] = n; });
  mc.conflicts.forEach(function(c) {
    var n = byId['c:' + c.id] || {};
    out.conflicts[c.id] = {check: c.check, answer: n.answer || 'not checked', where: where(n), note: n.note,
                           at: when(n.edited || n.ms)};
  });
  notes.forEach(function(n) {
    if (n.type === 'answer' && !out.conflicts[n.conflict]) {
      // Answered on an earlier map whose conflict is no longer open.
      out.conflicts[n.conflict] = {answer: n.answer || 'not checked', where: where(n), note: n.note,
                                   at: when(n.edited || n.ms)};
    } else if (n.type === 'flag') {
      out.flags.push({at: when(n.ms), place: n.place, decks: n.decks, page: n.shown || undefined, start: n.start,
                      approx: n.approx || undefined, demo: n.demo || undefined, where: where(n), note: n.note});
    } else if (n.type === 'found') {
      out.found.push({first: when(n.ms), last: when(n.last), times: n.count, place: n.place, problem: n.problem,
                      where: where(n), note: n.note});
    } else if (n.type === 'added') {
      out.added.push({at: when(n.ms), place: n.place, where: where(n), note: n.note});
    }
  });
  return JSON.stringify(out, null, 2);
}

// The usage log split into parts the phone's clipboard can hold (at most `max`
// characters each), whole lines only. Each part starts with the log header and
// "Part k of N". Also runs in the page.
function splitLog(header, text, max) {
  var NL = String.fromCharCode(10);
  var lines = text ? text.split(NL) : [];
  var room = max - header.length - 24;
  var groups = [];
  var cur = [];
  var len = 0;
  lines.forEach(function(l) {
    if (cur.length && len + l.length + 1 > room) {
      groups.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(l);
    len += l.length + 1;
  });
  if (cur.length) {
    groups.push(cur);
  }
  return groups.map(function(g, i) {
    return header + NL + 'Part ' + (i + 1) + ' of ' + groups.length + NL + NL + g.join(NL) + NL;
  });
}

// Runs inside the page. `S` is the state embedded by buildPage(); `V` is
// venues.js venueLib().
function pageMain(S, V, CL, SH) {
  var $ = function(id) { return document.getElementById(id); };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var pastedBundle = null;
  var sailingsFor = null;
  var fetchedShips = null;  // handed back to the phone for caching

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
      return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
    });
  }

  function dateObj(iso) {
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function niceDate(iso) {
    var d = dateObj(iso);
    return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }

  function returnUrl() {
    var m = /[?&]return_to=([^&]*)/.exec(location.search);
    return m ? decodeURIComponent(m[1]) : 'pebblejs://close#';
  }

  // ---- Navigation. The venue screens sit under Cruise: a Back arrow instead
  // of a nav change, and the edit screen swaps the nav for its own bar.
  var navButtons = document.querySelectorAll('nav button');
  function show(id, title, sub) {
    Array.prototype.forEach.call(document.querySelectorAll('.screen'), function(s) {
      s.classList.toggle('active', s.id === id);
    });
    $('title').textContent = title;
    $('subtitle').textContent = sub || '';
    $('back').hidden = id !== 'venues' && id !== 'venueEdit' && id !== 'help' && id !== 'plan';
    document.body.classList.remove('importing');
    document.body.classList.toggle('editing', id === 'venueEdit');
    $('vFab').hidden = true;  // renderVenues() shows it
    window.scrollTo(0, 0);
  }
  Array.prototype.forEach.call(navButtons, function(b) {
    b.addEventListener('click', function() {
      var id = b.getAttribute('data-screen');
      Array.prototype.forEach.call(navButtons, function(x) { x.classList.toggle('active', x === b); });
      show(id, b.textContent);
      if (id === 'events' && editing === null) {
        renderEvents();  // picks up changes made under Filters
      } else if (id === 'cruise') {
        renderStatus();  // Ready to sail picks up the Me and Filters tabs
        renderVenueCard();
        renderShare();
      }
    });
  });
  function goTo(id) {
    document.querySelector('nav [data-screen=' + id + ']').click();
  }

  // ---- Status card
  function renderStatus() {
    var st = S.status || {};
    var html = '';
    if (st.error) {
      html += '<div class="card warn"><h2>' + esc(st.title || 'Last download failed') + '</h2><p>' + esc(st.error) + '</p>' +
        (st.at ? '<p class="muted">' + esc(st.at) + '</p>' : '') + '</div>';
    }
    if (!S.cruise) {
      html += '<div class="card hero"><h2>No cruise data yet</h2><p>Your watch is showing a demo. ' +
        'Pick your ship and sailing below, then tap Download before you sail, while you have internet.</p></div>';
    } else {
      var c = S.cruise;
      html += '<div class="card hero"><h2>' + esc(c.shipName) + '</h2><p>Sails ' + esc(niceDate(c.sailDate)) +
        (c.nights ? ' &middot; ' + c.nights + ' nights' : '') + '</p><div class="rows">' +
        '<div class="row"><span>Itinerary</span><span>' + c.days + ' days</span></div>' +
        '<div class="row"><span>Activity schedule</span><span>' +
        (c.published ? c.events + ' events' : '<span class="chip">Not published yet</span>') + '</span></div>' +
        '<div class="row"><span>Last sync</span><span>' + esc(c.lastSync) + '</span></div></div>' +
        (c.published ? '' : '<p class="muted" style="margin-top:8px">Royal usually publishes it about two ' +
          'weeks before sailing. Download again then, before you sail; your stars and settings are kept. Once it ' +
          'is downloaded, Royal Pebble works at sea with no internet.</p>') + '</div>';
      if (readyShown()) {
        html += readyCard();
      }
    }
    if (S.watchFull) {
      var when = dayLabel(S.watchFull.date) + ' ' + shortClock(S.watchFull.time);
      html += '<div class="card warn"><h2>Open Royal Pebble before ' + esc(when) + '</h2><p>Your watch ' +
        'ran out of room for starred events and alerts from ' + esc(when) + ' on. Open Royal Pebble on the ' +
        'watch with this phone nearby before then, and none are missed.</p></div>';
    }
    var changes = starChangeList();
    if (changes.length) {
      html += '<div class="card warn"><h2>Changed since your last sync</h2><p>Royal changed ' +
        (changes.length === 1 ? 'a starred event' : changes.length + ' starred events') + '. Moved stars follow ' +
        'the new time, and so do their reminders.</p><div class="rows">' + changes.map(function(c) {
          return '<div class="chg"><b>' + esc(c.title) + '</b><span>' + esc(starChangeText(c)) + '</span></div>';
        }).join('') + '</div></div>';
    }
    $('status').innerHTML = html;
  }

  // ---- Ready to sail (docs/DESIGN.md §12.2): three checks under the
  // cruise card, from the first download until embark day ends (04:00 the next
  // day). It replaces the old "All set" line.
  var TICK = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l5 5 11-11"/></svg>';
  var BANG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="10" y="3" width="4" height="12" rx="2"/>' +
    '<circle cx="12" cy="19.5" r="2.2"/></svg>';

  var backupAt = S.backupAt || 0;  // when Share my plan's Copy was last tapped (the Backup saved check)
  var backupChanged = false;

  function readyShown() {
    var end = dateObj(S.cruise.sailDate);
    end.setDate(end.getDate() + 1);
    end.setHours(4);
    return (S.pageNow || Date.now()) < end.getTime();
  }

  // The busiest day's events for the watch, with the categories hidden under
  // Filters now: {date, n}, or null without days.
  function busiestDay() {
    var best = null;
    (S.dayLoad || []).forEach(function(d) {
      var n = d.fixed;
      d.cats.forEach(function(c) {
        if (hidden.indexOf(c[0]) === -1 && hidden.indexOf(c[0] + ' / ' + c[1]) === -1 && !(c[3] & ageHideMask())) {
          n += c[2];
        }
      });
      if (!best || n > best.n) {
        best = {date: d.date, n: n};
      }
    });
    return best;
  }

  // [{ok, title, text, fix, act}]: every day downloaded, stateroom set, fits on the watch.
  function readyChecks() {
    var c = S.cruise;
    var max = S.maxEvents || 160;
    var list = [];
    if (c.published && c.savedDays >= c.days) {
      list.push({ok: true, title: 'Every day downloaded', text: c.days + ' of ' + c.days + ' days, schedule published'});
    } else {
      list.push({title: c.published ? 'Some days have no events yet' : 'Schedule not published yet',
        text: c.published ? 'Royal lists events for ' + c.savedDays + ' of ' + c.days + ' days so far.' :
          'Royal usually publishes it about two weeks before sailing.',
        fix: 'Download again', act: 'download'});
    }
    var room = $('stateroom').value.trim();
    if (room && (!MR.cabins || roomCabin())) {
      list.push({ok: true, title: 'Stateroom set', text: room + (MR.cabins ? ', found on the ship map' : '')});
    } else {
      list.push({title: room ? 'Stateroom not on the ship map' : 'Stateroom not set',
        text: room ? room + " isn't on the " + MR.shipName + ' deck plans. Check the number.' :
          'The watch needs it for directions from your cabin.',
        fix: 'Set on Me tab', act: 'me'});
    }
    var b = busiestDay();
    if (b && b.n > max) {
      list.push({title: 'Too many events on ' + dayLabel(b.date), text: b.n + ' events; the watch keeps ' + max +
        ' and drops the earliest.', fix: 'Hide categories', act: 'filters'});
    } else if (S.watchFull) {
      list.push({title: 'Watch runs out of room', text: 'No room for starred events and alerts from ' +
        dayLabel(S.watchFull.date) + ' ' + shortClock(S.watchFull.time) + ' on. See below.'});
    } else {
      list.push({ok: true, title: 'Fits on the watch',
        text: b ? 'Busiest day ' + b.n + ' of ' + max + ' events' : 'No events yet'});
    }
    // Dining room and ship clock go after the stateroom, the rest after the fit.
    var more = readyMore({now: S.pageNow || Date.now(), dining: $('dining').value, clockNote: $('clockNote').value,
      clock: S.clock || null, watch: S.watchSaved || null, sailDate: c.sailDate,
      generated: c.generatedMs || null, alert: S.alertFired || null,
      log: {on: switchOn('logOn'), count: (S.usage && S.usage.count) || 0}, backupAt: backupAt});
    return list.slice(0, 2).concat(more.slice(0, 2), list.slice(2), more.slice(2));
  }

  function readyCard() {
    var checks = readyChecks();
    var left = checks.filter(function(x) { return !x.ok; }).length;
    return '<div class="card ready' + (left ? '' : ' done') + '"><div class="rhead">READY TO SAIL?</div><h2>' +
      (left ? left + (left === 1 ? ' thing' : ' things') + ' left before you go offline' :
        "You're ready to go offline") + '</h2>' + checks.map(function(x) {
        return '<div class="rcheck' + (x.ok ? '' : ' todo') + '">' + (x.ok ? TICK : BANG) + '<div><b>' +
          esc(x.title) + '</b><span>' + esc(x.text) + '</span>' +
          (x.fix ? '<button class="resbtn" data-ready="' + x.act + '">' + x.fix + '</button>' : '') + '</div></div>';
      }).join('') + '</div>';
  }

  $('status').addEventListener('click', function(ev) {
    var act = ev.target.getAttribute && ev.target.getAttribute('data-ready');
    if (act === 'download') {
      if ($('download').disabled) {
        $('download').scrollIntoView();
      } else {
        $('download').click();
      }
    } else if (act === 'me') {
      goTo('me');
      $('stateroom').focus();
    } else if (act === 'filters') {
      goTo('filters');
    } else if (act === 'dining' || act === 'clock' || act === 'alerts' || act === 'log') {
      goTo('me');
      var target = {dining: 'dining', clock: 'clockNote', alerts: 'testAlerts', log: 'logOn'}[act];
      $(target).scrollIntoView();
      if (act === 'dining' || act === 'clock') {
        $(target).focus();
      }
    } else if (act === 'backup') {
      $('shareCard').scrollIntoView();
    }
  });

  // Starred events the last sync moved or cancelled (index.js useBundle).
  function starChangeList() {
    return (S.starChanges && Array.isArray(S.starChanges.list)) ? S.starChanges.list : [];
  }

  function starChangeText(c) {
    var was = dayLabel(c.date) + ' ' + shortClock(c.time);
    if (c.kind === 'moved') {
      var timeChanged = c.to.date !== c.date || c.to.time !== c.time;
      var now = [timeChanged ? dayLabel(c.to.date) + ' ' + shortClock(c.to.time) : '',
                 c.to.venue !== c.venue ? c.to.venue : ''].filter(Boolean);
      var old = [timeChanged ? was : '', c.to.venue !== c.venue ? c.venue : ''].filter(Boolean);
      return 'Moved: now ' + now.join(', ') + ' (was ' + old.join(', ') + '). Still starred.';
    }
    if (c.kind === 'check') {
      return 'Was ' + was + '. Royal lists ' + (c.options || 'several') + ' new times; star the one you want ' +
        'under Events.';
    }
    return 'Cancelled (was ' + was + (c.venue ? ', ' + c.venue : '') + '). Star removed.';
  }

  // ---- Ship and sailing pickers
  function fillShips() {
    var sel = $('ship');
    var current = S.cruise ? S.cruise.shipCode : '';
    var html = '<option value="">Choose a ship</option>';
    (S.ships || []).forEach(function(s) {
      html += '<option value="' + esc(s.code) + '"' + (s.code === current ? ' selected' : '') + '>' +
        esc(s.name) + '</option>';
    });
    if (current && !(S.ships || []).some(function(s) { return s.code === current; })) {
      html += '<option value="' + esc(current) + '" selected>' + esc(S.cruise.shipName) + '</option>';
    }
    sel.innerHTML = html;
  }

  function useDateInput(message) {
    $('sailing').style.display = 'none';
    var input = $('sailDate');
    input.style.display = 'block';
    if (!input.value && S.cruise && $('ship').value === S.cruise.shipCode) {
      input.value = S.cruise.sailDate;
    }
    $('sailHelp').textContent = message;
    $('sailHelp').className = 'help';
    updateDownload();
  }

  function apiGet(path, onJson, onFail) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', S.api + path, true);
    xhr.setRequestHeader('AppKey', S.appKey);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 20000;
    xhr.onload = function() {
      if (xhr.status >= 400) {
        onFail('error ' + xhr.status);
        return;
      }
      onJson(xhr.responseText);
    };
    xhr.onerror = xhr.ontimeout = function() { onFail('no internet?'); };
    xhr.send();
  }

  // Same rules as royal.js parseShips/shipName.
  function refreshShips() {
    apiGet('/en/royal/web/v2/ships', function(text) {
      var list = [];
      try {
        list = (JSON.parse(text).payload.ships || []).filter(function(s) { return s.brand === 'R'; })
          .map(function(s) {
            var n = String(s.name || s.shipCode);
            if (n === n.toUpperCase()) {
              n = n.toLowerCase().replace(/\b[a-z]/g, function(c) { return c.toUpperCase(); })
                .replace(/ Of The /g, ' of the ');
            }
            return {code: s.shipCode, name: n};
          })
          .sort(function(a, b) { return a.name < b.name ? -1 : 1; });
      } catch (e) {
        list = [];
      }
      if (list.length) {
        fetchedShips = list;
        S.ships = list;
        var keep = $('ship').value;
        fillShips();
        if (keep) {
          $('ship').value = keep;
        }
      }
    }, function() {
      if (!(S.ships || []).length) {
        $('sailHelp').textContent = 'Couldn\'t load the ship list (no internet?). Connect and reopen settings.';
      }
    });
  }

  function loadSailings() {
    var code = $('ship').value;
    sailingsFor = code;
    var sel = $('sailing');
    sel.style.display = 'block';
    $('sailDate').style.display = 'none';
    $('sailHelp').textContent = '';
    if (!code) {
      sel.innerHTML = '<option value="">Choose a ship first</option>';
      sel.disabled = true;
      updateDownload();
      return;
    }
    sel.disabled = true;
    sel.innerHTML = '<option value="">Loading sailings...</option>';
    updateDownload();
    var xhr = new XMLHttpRequest();
    xhr.open('GET', S.api + '/en/royal/web/v3/ships/' + encodeURIComponent(code) + '/voyages', true);
    xhr.setRequestHeader('AppKey', S.appKey);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 20000;
    xhr.onload = function() {
      if (sailingsFor !== code) {
        return;
      }
      var dates = {};
      var re = /"sailDate"\s*:\s*"(\d{8})"/g;
      var m;
      while ((m = re.exec(xhr.responseText))) {
        var iso = m[1].slice(0, 4) + '-' + m[1].slice(4, 6) + '-' + m[1].slice(6, 8);
        if (iso >= S.oldestSailDate) {
          dates[iso] = true;
        }
      }
      var list = Object.keys(dates).sort();
      if (xhr.status >= 400 || !list.length) {
        useDateInput(xhr.status >= 400 ? 'Couldn\'t load sailings (error ' + xhr.status + '). Enter the sail date:'
                                       : 'No upcoming sailings listed. Enter the sail date:');
        return;
      }
      var current = S.cruise && S.cruise.shipCode === code ? S.cruise.sailDate : '';
      var html = '<option value="">Choose a sailing</option>';
      list.forEach(function(iso) {
        html += '<option value="' + iso + '"' + (iso === current ? ' selected' : '') + '>' + niceDate(iso) + '</option>';
      });
      sel.innerHTML = html;
      sel.disabled = false;
      updateDownload();
    };
    xhr.onerror = xhr.ontimeout = function() {
      if (sailingsFor === code) {
        useDateInput('Couldn\'t load sailings (no internet?). Enter the sail date:');
      }
    };
    xhr.send();
  }

  function chosenDate() {
    return $('sailDate').style.display === 'block' ? $('sailDate').value : $('sailing').value;
  }

  function updateDownload() {
    var sailing = !!($('ship').value && /^\d{4}-\d{2}-\d{2}$/.test(chosenDate()));
    $('download').disabled = !sailing;
    var login = !!($('rcEmail').value.trim() && $('rcPassword').value);
    $('downloadLogin').disabled = !(sailing && login);
    $('loginHelp').textContent = sailing ? (login ? '' : 'Type your Royal Caribbean email and password.') :
      'Pick your ship and sailing above first.';
  }

  $('ship').addEventListener('change', loadSailings);
  $('sailing').addEventListener('change', updateDownload);
  $('sailDate').addEventListener('input', updateDownload);
  $('loginToggle').addEventListener('click', function() {
    var open = $('loginBox').hidden;
    $('loginBox').hidden = !open;
    $('loginToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    $('loginToggle').textContent = open ? 'Hide the Royal login' : 'Advanced download with your Royal login';
    if (open) {
      $('rcEmail').focus();
    }
  });
  $('rcEmail').addEventListener('input', updateDownload);
  $('rcPassword').addEventListener('input', updateDownload);

  // ---- Paste-in backup
  function checkPaste() {
    var text = $('paste').value.trim();
    var help = $('pasteHelp');
    pastedBundle = null;
    if (!text) {
      help.textContent = '';
      return;
    }
    var b;
    try {
      b = JSON.parse(text);
    } catch (e) {
      help.textContent = 'That isn\'t complete cruise data. Paste the whole text from the sync tool.';
      help.className = 'help error';
      return;
    }
    var ok = b && b.format === 'cruise-watch' && b.v === 1 && /^\d{4}-\d{2}-\d{2}$/.test(b.sailDate || '') &&
      Array.isArray(b.itinerary) && b.itinerary.length && b.schedule && Array.isArray(b.schedule.events);
    if (!ok) {
      help.textContent = b && b.format === 'cruise-watch' && b.v !== 1
        ? 'This data is from a newer version of the sync tool. Update Royal Pebble.'
        : 'That isn\'t Royal Pebble data.';
      help.className = 'help error';
      return;
    }
    pastedBundle = b;
    help.textContent = 'Looks good: ' + ((b.ship && b.ship.name) || 'ship') + ', sails ' + niceDate(b.sailDate) +
      ', ' + (b.schedule.events.length ? b.schedule.events.length + ' events' : 'schedule not published yet') +
      '. Tap Save to use it.';
    help.className = 'help ok';
  }
  $('paste').addEventListener('input', checkPaste);

  // ---- Past days and finished events are hidden (same rules as the watch):
  // a watch day ends at 04:00 the next morning; an event is finished at its end,
  // or 30 minutes after it starts when it has no length. Uses the phone's clock.
  var FINISHED_GRACE = 30;
  function epochDays(iso) {
    var p = iso.split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  }
  var sailDays = S.cruise ? epochDays(S.cruise.sailDate) : 0;
  function nowCruise() {
    var d = new Date();
    return (Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000) - sailDays) * 1440 +
      d.getHours() * 60 + d.getMinutes();
  }
  function dayIsPast(iso) {
    return S.cruise ? nowCruise() >= (epochDays(iso) - sailDays + 1) * 1440 + 240 : false;
  }
  // Untimed entries last until their day ends.
  function isFinished(date, time, minutes) {
    if (!S.cruise) {
      return false;
    }
    if (dayIsPast(date)) {
      return true;
    }
    var m = mins(time);
    if (m === null) {
      return false;
    }
    var start = (epochDays(date) - sailDays) * 1440 + (m < 240 ? m + 1440 : m);
    return start + (minutes > 0 ? minutes : FINISHED_GRACE) <= nowCruise();
  }

  // ---- Days: per-day ship/local offset, all-aboard buffer or exact time, and
  // itinerary edits (skipped or added ports). Same rules as slice.js buildDay.
  var itinerary = S.itinerary || [];
  var days = {};       // date -> {offset, buffer, allAboard, edit}, being edited
  var openDay = null;  // date of the expanded card
  var showEdit = {};   // date -> itinerary edit fields shown
  var TYPE_NAMES = {EMBARK: 'Embark', DEBARK: 'Debark', DOCKED: 'Docked', TENDERED: 'Tender', CRUISING: 'At sea'};
  itinerary.forEach(function(d) {
    days[d.date] = JSON.parse(JSON.stringify((S.days || {})[d.date] || {}));
    showEdit[d.date] = !!days[d.date].edit;
  });

  function mins(hhmm) {
    if (!hhmm) {
      return null;
    }
    var p = hhmm.split(':');
    return (+p[0]) * 60 + (+p[1]);
  }

  function hhmm(m) {
    m = ((m % 1440) + 1440) % 1440;
    return (m < 600 ? '0' : '') + Math.floor(m / 60) + ':' + (m % 60 < 10 ? '0' : '') + (m % 60);
  }

  // "1:00 PM"; times past midnight say so.
  function clock(m) {
    var t = ((m % 1440) + 1440) % 1440;
    var h = Math.floor(t / 60);
    var s = (h % 12 === 0 ? 12 : h % 12) + ':' + (t % 60 < 10 ? '0' : '') + (t % 60) + (h < 12 ? ' AM' : ' PM');
    return s + (m >= 1440 ? ' (next day)' : (m < 0 ? ' (day before)' : ''));
  }

  function afterMidnight(m, arrive) {
    if (m === null) {
      return null;
    }
    return m < 240 || (arrive !== null && m < arrive) ? m + 1440 : m;
  }

  function shortPort(port) {
    var name = (port || '').split(',')[0];
    var paren = name.match(/\(([^)]+)\)/);
    return (paren ? paren[1] : name).trim();
  }

  function typeName(t) {
    return TYPE_NAMES[t] || (t ? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ') : 'Port');
  }

  // Same as slice.js defaultBuffer: tender ports get 60 minutes.
  function defaultBuffer(type) {
    return /TENDER/.test(type || '') ? 60 : 30;
  }

  // Same as slice.js warnPeriod (docs/DESIGN.md §12.3).
  var WARN_PERIODS = [30, 60, 90, 120];
  function warnPeriodOf(d) {
    var v = days[d.date].warn;
    return WARN_PERIODS.indexOf(v) !== -1 ? v : defaultBuffer(effective(d).type);
  }
  var MAX_SHIFT = 120;

  // Royal's day with this page's edits applied.
  function effective(d) {
    var e = days[d.date].edit || {};
    var out = {};
    ['type', 'port', 'arrive', 'depart'].forEach(function(k) {
      out[k] = e.hasOwnProperty(k) ? e[k] : d[k];
    });
    return out;
  }

  // {ship: all-aboard in ship time, depart: local, exact, royal}, minutes from
  // the day's midnight; null where there is none. `royal`: the day has Royal's
  // gangway time (§12.3), which comes before the buffer.
  function allAboardOf(d) {
    var set = days[d.date];
    var it = effective(d);
    var depart = afterMidnight(mins(it.depart), mins(it.arrive));
    var royal = typeof d.royal === 'number';
    if (it.type === 'DEBARK' || it.type === 'CRUISING') {
      return {ship: null, depart: depart};
    }
    if (set.allAboard != null) {
      return {ship: afterMidnight(mins(set.allAboard), null), depart: depart, exact: true, royal: royal};
    }
    if (royal) {
      return {ship: d.royal - (set.offset || 0) + (set.shift || 0), depart: depart, royal: true};
    }
    var buffer = set.buffer || defaultBuffer(it.type);
    return {ship: depart === null ? null : depart - (set.offset || 0) - buffer, depart: depart};
  }

  function offsetText(o) {
    if (!o) {
      return 'Same as ship';
    }
    var a = Math.abs(o);
    var t = a % 60 ? Math.floor(a / 60) + ':' + (a % 60 < 10 ? '0' : '') + (a % 60) + ' h' :
      (a / 60) + (a === 60 ? ' hour' : ' hours');
    return (o > 0 ? '+' : '&minus;') + t;
  }

  // Drops defaults and edits that match Royal, so "Edited" means something changed.
  function prune(d) {
    var set = days[d.date];
    if (!set.offset) {
      delete set.offset;
    }
    if (set.buffer === defaultBuffer(effective(d).type)) {
      delete set.buffer;
    }
    if (!set.shift) {
      delete set.shift;
    }
    if (set.warn === defaultBuffer(effective(d).type)) {
      delete set.warn;
    }
    if (set.edit) {
      Object.keys(set.edit).forEach(function(k) {
        if (set.edit[k] === d[k]) {
          delete set.edit[k];
        }
      });
      if (!Object.keys(set.edit).length) {
        delete set.edit;
      }
    }
  }

  function isEdited(date) {
    var set = days[date];
    return Object.keys(set).some(function(k) { return k !== 'allAboard' || set.allAboard; });
  }

  function dayTitle(d) {
    var it = effective(d);
    var dt = dateObj(d.date);
    return DAYS[dt.getDay()] + ' ' + MONTHS[dt.getMonth()] + ' ' + dt.getDate() + ' &middot; ' +
      esc(it.type === 'CRUISING' ? 'At sea' : (shortPort(it.port) || 'Port'));
  }

  function daySummary(d) {
    var it = effective(d);
    var arrive = mins(it.arrive);
    var depart = afterMidnight(mins(it.depart), arrive);
    var line;
    if (it.type === 'CRUISING') {
      line = 'At sea';
    } else if (it.type === 'EMBARK') {
      line = 'Embark' + (depart !== null ? ' &middot; sails ' + clock(depart) : '');
    } else if (it.type === 'DEBARK') {
      line = 'Debark' + (arrive !== null ? ' &middot; arrives ' + clock(arrive) : '');
    } else {
      line = esc(typeName(it.type)) + (arrive !== null || depart !== null ?
        ' &middot; ' + (arrive !== null ? clock(arrive) : '?') + ' &ndash; ' +
        (depart !== null ? clock(depart) : '?') + ' local' : '');
    }
    var aa = allAboardOf(d);
    if (aa.ship !== null && openDay !== d.date) {
      line += '<br>All aboard ' + clock(aa.ship) + ' ship time';
    }
    return line;
  }

  function seg(act, options, current) {
    return '<div class="seg">' + options.map(function(o) {
      return '<button data-act="' + act + '" data-v="' + esc(o[0]) + '" aria-pressed="' + (o[0] === current) + '">' +
        o[1] + '</button>';
    }).join('') + '</div>';
  }

  function shiftText(m) {
    return m ? (m > 0 ? '+' : '&minus;') + Math.abs(m) + ' min' : 'Royal\'s time';
  }

  function isTender(d) {
    return /TENDER/.test(effective(d).type || '');
  }

  function dayBody(d, i) {
    var set = days[d.date];
    var it = effective(d);
    var id = 'd' + i;
    var html = '';
    var aa = allAboardOf(d);
    var offset = set.offset || 0;
    var hasAboard = it.type !== 'CRUISING' && it.type !== 'DEBARK';
    var period = warnPeriodOf(d);

    if (hasAboard && isTender(d)) {
      html += '<div class="notice"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 1.5 21h21z"/>' +
        '<path d="M11 10h2v5h-2zm0 7h2v2h-2z" fill="var(--warning-container)"/></svg><span>Tender port. Boats ' +
        'back to the ship can have long lines, so the warning period is ' + period + ' minutes today. Make it ' +
        'longer if you like.</span></div>';
    }

    if (it.type !== 'CRUISING') {
      html += '<label>Local time vs ship time</label><div class="stepper">' +
        '<button data-act="offset" data-v="-60" aria-label="Local time one hour earlier">&minus;</button>' +
        '<output>' + offsetText(offset) + '</output>' +
        '<button data-act="offset" data-v="60" aria-label="Local time one hour later">+</button></div>' +
        '<p class="help">' + (offset ? 'Local time is ' + offsetText(Math.abs(offset)).slice(1) +
          (offset > 0 ? ' ahead of' : ' behind') + ' ship time. ' : '') +
        'Royal lists port times in local time; the watch counts down in ship time.</p>';
    }

    if (hasAboard && aa.royal) {
      // Royal's gangway time, moved in 5-minute steps (§12.3).
      html += '<label>All aboard <span class="chip ok">From Royal</span></label>';
      if (aa.exact) {
        html += '<label for="' + id + 'aa">All-aboard time (ship time)</label>' +
          '<input type="time" id="' + id + 'aa" data-f="allAboard" value="' + esc(set.allAboard || '') + '">' +
          '<button class="textbtn" data-act="royal">Use Royal\'s time</button>';
      } else {
        html += '<div class="stepper">' +
          '<button data-act="shift" data-v="-5" aria-label="5 minutes earlier">&minus;</button>' +
          '<output>' + shiftText(set.shift || 0) + '</output>' +
          '<button data-act="shift" data-v="5" aria-label="5 minutes later">+</button></div>';
      }
    } else if (hasAboard) {
      html += '<label>All aboard</label>' +
        seg('aboard', [['30', '30 min'], ['45', '45 min'], ['60', '60 min'], ['exact', 'Exact']],
            aa.exact ? 'exact' : String(set.buffer || defaultBuffer(it.type)));
    }
    if (hasAboard) {
      if (aa.royal) {
        // Royal's help goes under the result below.
      } else if (aa.exact) {
        html += '<label for="' + id + 'aa">All-aboard time (ship time)</label>' +
          '<input type="time" id="' + id + 'aa" data-f="allAboard" value="' + esc(set.allAboard || '') + '">';
      } else {
        html += '<p class="help">Before departure. ' + (defaultBuffer(it.type) === 60 ?
          'Tender port: 60 min unless you change it.' : 'Allow more time at tender ports.') + '</p>';
      }
      if (aa.ship !== null) {
        html += '<div class="result"><small>ALL ABOARD</small><strong>' + clock(aa.ship) + ' ship' +
          (offset ? ' &middot; ' + clock(aa.ship + offset) + ' local' : ' and local') + '</strong>' +
          (aa.depart !== null ? '<span>Departs ' + clock(aa.depart) + ' local' +
            (offset ? ' &middot; ' + clock(aa.depart - offset) + ' ship' : '') + '</span>' : '') + '</div>';
      } else {
        html += '<p class="help error">' + (aa.exact ? 'Enter the all-aboard time.' :
          'No departure time, so no countdown. Add one ' + (showEdit[d.date] ? 'below' : 'under Change itinerary') +
          ', or pick Exact.') + '</p>';
      }
      if (aa.royal && !aa.exact) {
        html += '<p class="help">Royal\'s gangway time. Move it in 5-minute steps if the ship says otherwise. ' +
          'Days without a Royal time use a buffer before departure instead.</p>' +
          '<button class="textbtn" data-act="exact">Type an exact time</button>';
      }

      html += '<label>Warning period</label>' +
        seg('warn', WARN_PERIODS.map(function(p) { return [String(p), String(p)]; }), String(period)) +
        '<p class="help">Minutes before all-aboard. ' + (aa.ship !== null ? 'The first alert buzzes at ' +
          clock(aa.ship - period) + ' ship, and the watch\'s bar turns red from then.' :
          'The first alert buzzes then, and the watch\'s bar turns red.') + '</p>';
    }

    html += '<div class="edit">';
    if (!showEdit[d.date]) {
      html += '<button class="textbtn" data-act="showEdit">Change itinerary</button>';
    } else {
      if (d.type !== 'EMBARK' && d.type !== 'DEBARK') {
        var types = [['DOCKED', 'Docked'], ['TENDERED', 'Tender'], ['CRUISING', 'At sea']];
        if (!TYPE_NAMES[d.type]) {
          types.unshift([d.type, typeName(d.type)]);
        }
        html += '<label>Day</label>' + seg('type', types, it.type) +
          '<p class="help">Skipped port: pick At sea. Added port: pick Docked or Tender and fill in the times.</p>';
      }
      if (it.type !== 'CRUISING') {
        html += '<label for="' + id + 'port">Port</label><input id="' + id + 'port" data-f="port" maxlength="60" ' +
          'value="' + esc(it.port) + '"><div class="times">';
        if (it.type !== 'EMBARK') {
          html += '<div><label for="' + id + 'arr">Arrives (local)</label><input type="time" id="' + id +
            'arr" data-f="arrive" value="' + esc(it.arrive || '') + '"></div>';
        }
        if (it.type !== 'DEBARK') {
          html += '<div><label for="' + id + 'dep">Departs (local)</label><input type="time" id="' + id +
            'dep" data-f="depart" value="' + esc(it.depart || '') + '"></div>';
        }
        html += '</div>';
      }
      if (set.edit) {
        var dep = afterMidnight(mins(d.depart), mins(d.arrive));
        html += '<p class="help">Royal\'s itinerary: ' + esc(typeName(d.type)) +
          (d.type !== 'CRUISING' ? ', ' + esc(shortPort(d.port)) : '') +
          (d.arrive ? ', arrives ' + clock(mins(d.arrive)) : '') + (dep !== null ? ', departs ' + clock(dep) : '') +
          '. Your changes stay when you download again.</p>';
      }
    }
    if (isEdited(d.date)) {
      html += '<button class="textbtn" data-act="reset">Undo all changes to this day</button>';
    }
    return html + '</div>';
  }

  function renderDays() {
    if (!itinerary.length) {
      $('dayList').innerHTML = '<div class="card hero"><h2>No cruise data yet</h2><p>Download your sailing on ' +
        'the Cruise screen, then set each day\'s all-aboard time and ship clock here.</p></div>';
      return;
    }
    var past = itinerary.filter(function(d) { return dayIsPast(d.date); }).length;
    if (past === itinerary.length) {
      $('dayList').innerHTML = '<div class="card"><h2>Your cruise has ended</h2><p class="muted">Past days are ' +
        'hidden. Welcome home!</p></div>';
      return;
    }
    $('dayList').innerHTML = (past ? '<p class="help" style="margin:0 2px 8px">' + past + ' past day' +
      (past === 1 ? ' is' : 's are') + ' hidden.</p>' : '') + itinerary.map(function(d, i) {
      if (dayIsPast(d.date)) {
        return '';
      }
      var open = openDay === d.date;
      return '<div class="day' + (open ? ' open' : '') + '" data-date="' + esc(d.date) + '">' +
        '<button class="day-head" data-act="toggle" aria-expanded="' + open + '"><span class="t"><b>' + dayTitle(d) +
        '</b><span class="muted">' + daySummary(d) + '</span></span>' +
        (isTender(d) ? '<span class="chip">Tender</span>' : '') +
        (isEdited(d.date) ? '<span class="chip">Edited</span>' : '') +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.6 16.6 13.2 12 8.6 7.4 10 6l6 6-6 6z"/></svg>' +
        '</button>' + (open ? '<div class="day-body">' + dayBody(d, i) + '</div>' : '') + '</div>';
    }).join('');
  }

  function dayOf(el) {
    var card = el.closest('.day');
    var date = card && card.getAttribute('data-date');
    for (var i = 0; i < itinerary.length; i++) {
      if (itinerary[i].date === date) {
        return itinerary[i];
      }
    }
    return null;
  }

  function setEdit(d, field, value) {
    var set = days[d.date];
    set.edit = set.edit || {};
    set.edit[field] = value;
  }

  $('dayList').addEventListener('click', function(ev) {
    var btn = ev.target.closest('[data-act]');
    var d = btn && dayOf(btn);
    if (!d) {
      return;
    }
    var set = days[d.date];
    var v = btn.getAttribute('data-v');
    switch (btn.getAttribute('data-act')) {
      case 'toggle':
        openDay = openDay === d.date ? null : d.date;
        break;
      case 'offset':
        set.offset = Math.max(-720, Math.min(720, (set.offset || 0) + (+v)));
        break;
      case 'shift':
        set.shift = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, (set.shift || 0) + (+v)));
        break;
      case 'exact':
        var ex = allAboardOf(d);
        set.allAboard = ex.ship !== null ? hhmm(ex.ship) : '';
        break;
      case 'royal':
        delete set.allAboard;
        break;
      case 'warn':
        set.warn = +v;
        break;
      case 'aboard':
        if (v === 'exact') {
          if (set.allAboard == null) {
            var aa = allAboardOf(d);
            set.allAboard = aa.ship !== null ? hhmm(aa.ship) : '';
          }
        } else {
          delete set.allAboard;
          set.buffer = +v;
        }
        break;
      case 'type':
        setEdit(d, 'type', v);
        if (v === 'CRUISING') {
          ['port', 'arrive', 'depart'].forEach(function(k) { delete set.edit[k]; });
          delete set.allAboard;
        } else if (d.type === 'CRUISING' && !set.edit.hasOwnProperty('port')) {
          set.edit.port = '';  // Royal's "Cruising" isn't a port name
        }
        break;
      case 'showEdit':
        showEdit[d.date] = true;
        break;
      case 'reset':
        days[d.date] = {};
        showEdit[d.date] = false;
        break;
    }
    prune(d);
    renderDays();
  });

  $('dayList').addEventListener('change', function(ev) {
    var f = ev.target.getAttribute('data-f');
    var d = f && dayOf(ev.target);
    if (!d) {
      return;
    }
    var value = ev.target.value.trim();
    if (f === 'allAboard') {
      days[d.date].allAboard = value;
    } else {
      setEdit(d, f, f === 'port' ? value : (value || null));
    }
    prune(d);
    renderDays();
  });

  // ---- Filters: Royal's featured events on/off, and categories to hide. Hidden
  // entries are "Category" or "Category / Subcategory", as slice.js reads them.
  var categories = S.categories || [];
  var hidden = (S.hiddenCats || ['Shop']).slice();
  var openCat = null;
  // Ages and Cost (docs/DESIGN.md §12.4): switches, not categories. Each row's
  // bit is its place here, as slice.js ageMask (and FEE_BIT) gives them; the
  // fee row (the last) is drawn under COST.
  var ageOn = (S.ageFilters || []).slice();
  var AGE_ROWS = [['adult', 'Hide Adult only events', '18+ and 21+'],
    ['young', 'Hide Teen and Kid only events', '17 and under'],
    ['family', 'Hide Family events', 'Family and all-ages events'],
    ['fee', 'Hide events with a fee', 'Royal lists them with Fee applies']];
  var FEE_ROW = 3;

  function ageHideMask() {
    var mask = 0;
    AGE_ROWS.forEach(function(a, i) {
      if (ageOn.indexOf(a[0]) !== -1) {
        mask |= 1 << i;
      }
    });
    return mask;
  }

  function renderAges() {
    var rows = AGE_ROWS.map(function(a, i) {
      var n = allEvents.filter(function(e) { return e.ages & (1 << i); }).length;
      var on = ageOn.indexOf(a[0]) !== -1;
      return '<div class="cat"><div class="switch-row"><span class="t"><b>' + a[1] + '</b><span class="muted">' +
        a[2] + (allEvents.length ? ' &middot; ' + n + (n === 1 ? ' event' : ' events') : '') + '</span></span>' +
        '<button class="switch" role="switch" data-age="' + a[0] + '" aria-checked="' + on + '" aria-label="' +
        a[1] + '"></button></div></div>';
    });
    $('ageList').innerHTML = rows.slice(0, FEE_ROW).join('');
    $('feeList').innerHTML = rows[FEE_ROW];
  }

  function onAgeClick(ev) {
    var btn = ev.target.closest('[data-age]');
    if (!btn) {
      return;
    }
    var name = btn.getAttribute('data-age');
    if (ageOn.indexOf(name) === -1) {
      ageOn.push(name);
    } else {
      ageOn = ageOn.filter(function(a) { return a !== name; });
    }
    renderAges();
  }
  $('ageList').addEventListener('click', onAgeClick);
  $('feeList').addEventListener('click', onAgeClick);

  $('featured').setAttribute('aria-checked', String(S.showFeatured !== false));
  $('featured').addEventListener('click', function() {
    $('featured').setAttribute('aria-checked', String(!featuredOn()));
  });
  function featuredOn() {
    return $('featured').getAttribute('aria-checked') === 'true';
  }

  // ---- Me > Help (docs/DESIGN.md §12.7), a screen under Me as the venues are
  // under Cruise. The button hints switch (§4.6) lives here.
  $('openHelp').addEventListener('click', function() { show('help', 'Help'); });
  function switchOn(id) {
    return $(id).getAttribute('aria-checked') === 'true';
  }
  function makeSwitch(id, on) {
    $(id).setAttribute('aria-checked', String(on));
    $(id).addEventListener('click', function() {
      $(id).setAttribute('aria-checked', String(!switchOn(id)));
    });
  }
  makeSwitch('hints', S.alwaysHints === true);
  makeSwitch('androidServes', S.androidServes === true);
  makeSwitch('testAlerts', S.testAlerts === true);
  function hintsOn() {
    return switchOn('hints');
  }
  $('gpsShips').innerHTML = (S.gpsShips || []).map(function(n) { return '<li>' + esc(n) + '</li>'; }).join('');
  // Help > Try a voice phrase: the last test's card (voicecard.cardLines).
  if (S.voiceTest && S.voiceTest.lines) {
    $('voiceTry').value = S.voiceTest.text || '';
    $('voiceLast').hidden = false;
    $('voiceLast').innerHTML = '<p class="rhead">LAST TEST' + (S.voiceTest.demo ? ' (DEMO DATA)' : '') + '</p>' +
      S.voiceTest.lines.map(function(l) { return '<div class="chg"><span>' + esc(l) + '</span></div>'; }).join('');
  }

  // Port and starboard (§12.7): only for a ship with a map, to set the sides right
  // on the first sailing with it.
  var SD = S.shipSides;
  var flipDecks = SD ? SD.flipDecks.slice() : [];
  if (SD) {
    $('sidesCard').hidden = false;
    $('sidesIntro').textContent = 'The ' + SD.name + ' map hasn\'t been checked on board for port and starboard ' +
      'yet. Check one known cabin: if its side is wrong, flip the whole ship or just the decks that are wrong, ' +
      'then turn on Sides checked on board.';
    makeSwitch('sidesOk', SD.confirmed);
    makeSwitch('flipAll', SD.all);
    $('flipDecks').innerHTML = SD.decks.map(function(d) {
      return '<button class="fchip" data-deck="' + d + '" aria-pressed="' + (flipDecks.indexOf(d) !== -1) + '">' +
        d + '</button>';
    }).join('');
    Array.prototype.forEach.call($('flipDecks').querySelectorAll('button'), function(b) {
      b.addEventListener('click', function() {
        var d = +b.getAttribute('data-deck'), i = flipDecks.indexOf(d);
        if (i === -1) {
          flipDecks.push(d);
        } else {
          flipDecks.splice(i, 1);
        }
        b.setAttribute('aria-pressed', String(i === -1));
      });
    });
  }

  function subKey(cat, sub) {
    return cat + ' / ' + sub;
  }

  function without(key) {
    hidden = hidden.filter(function(h) { return h !== key; });
  }

  function subShown(c, sub) {
    return hidden.indexOf(c.name) === -1 && hidden.indexOf(subKey(c.name, sub)) === -1;
  }

  function catSummary(c) {
    if (c.name === 'Casino') {
      // Matched on the phone (slice.js isCasino), docs/DESIGN.md §12.4.
      return (hidden.indexOf(c.name) !== -1 ? 'Hidden &middot; ' : '') + 'Casino Royale and casino games &middot; ' +
        c.n + (c.n === 1 ? ' event' : ' events');
    }
    if (hidden.indexOf(c.name) !== -1) {
      return 'Hidden' + (c.name === 'Shop' ? ' &middot; mostly promotions' : '') + ' &middot; ' + c.n + ' events';
    }
    var shown = c.subs.filter(function(s) { return subShown(c, s.name); });
    var n = shown.reduce(function(t, s) { return t + s.n; }, 0);
    return (c.subs.length > 1 ? shown.length + ' of ' + c.subs.length + ' subcategories &middot; ' : '') +
      n + (n === 1 ? ' event' : ' events');
  }

  function renderCats() {
    if (!categories.length) {
      $('catList').innerHTML = '<div class="card"><h2>Categories</h2><p class="muted">' +
        (S.cruise ? 'They appear here once Royal publishes the activity schedule, about two weeks before ' +
          'sailing. Shop is hidden until then.' : 'Download your sailing on the Cruise screen first.') + '</p></div>';
      return;
    }
    $('catList').innerHTML = '<div class="cats">' + categories.map(function(c, i) {
      var on = hidden.indexOf(c.name) === -1;
      var open = openCat === c.name && on && c.subs.length > 1;
      var html = '<div class="cat' + (open ? ' open' : '') + '" data-i="' + i + '"><div class="switch-row">' +
        '<span class="t"><button class="cat-name" data-act="open" aria-expanded="' + open + '"><b>' + esc(c.name) +
        '</b><span class="muted">' + catSummary(c) + '</span></button></span>' +
        '<button class="switch" role="switch" data-act="cat" aria-checked="' + on + '" aria-label="' + esc(c.name) +
        '"></button></div>';
      if (open) {
        html += '<div class="chips">' + c.subs.map(function(s, j) {
          var shown = subShown(c, s.name);
          return '<button class="fchip" data-act="sub" data-j="' + j + '" aria-pressed="' + shown + '">' +
            (shown ? '&check; ' : '') + esc(s.name || 'Other') + '</button>';
        }).join('') + '</div>';
      }
      return html + '</div>';
    }).join('') + '</div>';
  }

  $('catList').addEventListener('click', function(ev) {
    var btn = ev.target.closest('[data-act]');
    var row = btn && btn.closest('.cat');
    if (!row) {
      return;
    }
    var c = categories[+row.getAttribute('data-i')];
    var act = btn.getAttribute('data-act');
    if (act === 'open') {
      openCat = openCat === c.name ? null : c.name;
    } else if (act === 'cat') {
      var on = hidden.indexOf(c.name) === -1;
      // Either way the subcategory choices start over.
      c.subs.forEach(function(s) { without(subKey(c.name, s.name)); });
      if (on) {
        hidden.push(c.name);
      } else {
        without(c.name);
      }
    } else if (act === 'sub') {
      var key = subKey(c.name, c.subs[+btn.getAttribute('data-j')].name);
      if (hidden.indexOf(key) === -1) {
        hidden.push(key);
      } else {
        without(key);
      }
      // All subcategories hidden: hide the category instead.
      if (c.subs.every(function(s) { return !subShown(c, s.name); })) {
        c.subs.forEach(function(s) { without(subKey(c.name, s.name)); });
        hidden.push(c.name);
      }
    }
    renderCats();
  });

  // ---- Events: browse the schedule, star events, and add personal entries.
  // Stars are keyed like slice.js starKey; only changes made here go back to
  // the phone, so stars set on the watch meanwhile aren't overwritten.
  var sched = S.schedule || null;
  var savedStars = S.stars || {};
  var finals = S.finals || {};  // star key: 1 last chance, 2 only show
  var starChanges = {};  // key -> true/false
  var starTimes = {};    // key -> when it was changed (ms), so the latest change wins
  var personal = (S.personal || []).slice();
  var editing = null;    // index in personal, -1 for a new entry, null when closed
  var allEvents = [];
  var evDates = [];
  var evDay = null;      // a date, 'starred', 'reserve' or 'clashes'
  var CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  var evByKey = {};
  var STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 ' +
    '1-6.1-4.4-4.3 6.1-.9z"/></svg>';

  function starKey(title, date, time, venue) {
    return [title, date, time || '', venue || ''].join('|');
  }

  // Minutes for sorting within a day; before 04:00 is after midnight, untimed first.
  function dayMinutes(time) {
    var m = mins(time);
    return m === null ? -1 : (m < 240 ? m + 1440 : m);
  }

  // "5:30p", as on the watch.
  function shortClock(time) {
    var m = mins(time);
    if (m === null) {
      return 'All day';
    }
    var h = Math.floor(m / 60);
    return (h % 12 === 0 ? 12 : h % 12) + ':' + (m % 60 < 10 ? '0' : '') + (m % 60) + (h < 12 ? 'a' : 'p');
  }

  function dayLabel(iso) {
    var d = dateObj(iso);
    return DAYS[d.getDay()] + ' ' + d.getDate();
  }

  // An event that login data also has (a shore excursion session, slice.js
  // inOrders, or a booked show or class, bookedAt): it shows once, under
  // FROM YOUR BOOKING.
  // slice.js titleKey: case, punctuation and the ® mark don't count.
  function titleKey(t) {
    return String(t || '').toLowerCase().replace(/[\u00ae\u2122\u00a9]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function inOrders(e) {
    var t = titleKey(e.title);
    return (S.orders || []).some(function(o) {
      return !!o.excursion === !!e.excursion && o.date === e.date && o.time === e.time && titleKey(o.title) === t;
    });
  }

  // Venue names as the phone makes them (venues.js scheduleVenues), so star
  // keys match: a blank title takes its venue code's table name.
  var schedTable = S.venues ? S.venues.table : {venues: {}, aliases: {}};
  var schedV = V.scheduleVenues(schedTable, sched);
  if (sched && sched.events) {
    var fi = {};
    (sched.fields || []).forEach(function(name, i) { fi[name] = i; });
    var infoRows = Array.isArray(sched.infos) ? sched.infos : [];
    var noteRows = Array.isArray(sched.notes) ? sched.notes : [];
    allEvents = sched.events.map(function(row) {
      var e = {
        title: row[fi.title], venue: schedV.names[row[fi.venue]] || '',
        cat: (sched.cats || [])[row[fi.cat]] || [], date: row[fi.date], time: row[fi.time],
        minutes: row[fi.minutes] || 0, featured: !!row[fi.featured], reservation: !!row[fi.reservation],
        paid: fi.paid !== undefined && !!row[fi.paid], price: fi.price !== undefined ? row[fi.price] : null
      };
      // Phase 4 details (docs/DATA_FORMAT.md `infos`, docs/DESIGN.md
      // §12.5): the age, arrive-early minutes and notes.
      var inf = fi.info !== undefined ? infoRows[row[fi.info]] : null;
      if (Array.isArray(inf)) {
        var age = Array.isArray(inf[0]) ? inf[0] : [];
        e.age = ageText(age[0], age[1]);
        e.early = e.time && typeof inf[1] === 'number' && inf[1] > 0 ? inf[1] : 0;
        e.notes = (Array.isArray(inf[2]) ? inf[2] : []).map(function(i) { return noteRows[i]; })
          .filter(function(n) { return Array.isArray(n) && typeof n[1] === 'string' && n[1]; })
          .map(function(n) { return n[1]; });
      }
      e.excursion = e.cat[0] === 'Shore excursions';  // docs/DATA_FORMAT.md
      if (e.excursion) {
        e.reservation = true;  // picked means booked, so it takes a reserved mark (slice.js)
        if (!e.minutes) {
          e.early = 0;  // an all-day rental meets at its listed time (slice.js)
        }
      }
      e.booked = inOrders(e);
      var ageRange = Array.isArray(inf) && Array.isArray(inf[0]) ? inf[0] : [];
      var tableName = e.venue && V.lookup(schedTable, e.venue,
        Object.prototype.hasOwnProperty.call(schedV.codes, e.venue) ? schedV.codes[e.venue] : null);
      e.ages = e.excursion ? 0 : ageMask(ageRange[0], ageRange[1], e.title, tableName || e.venue);  // Filters > Ages
      if (!e.paid && Array.isArray(inf) && Array.isArray(inf[2]) && inf[2].some(function(i) {
        return Array.isArray(noteRows[i]) && noteRows[i][0] === 'fee';
      })) {
        e.ages |= 1 << FEE_ROW;  // Filters > Cost (slice.js FEE_BIT)
        e.fee = true;
      }
      e.cat = eventCat(e.title, e.venue, e.cat);  // Casino (slice.js)
      e.key = starKey(e.title, e.date, e.time, e.venue);
      e.search = (e.title + ' ' + e.venue).toLowerCase();
      evByKey[e.key] = e;
      return e;
    }).sort(function(a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : dayMinutes(a.time) - dayMinutes(b.time) ||
        (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
    });
  }
  evDates = itinerary.map(function(d) { return d.date; });
  if (!evDates.length) {
    allEvents.forEach(function(e) {
      if (evDates.indexOf(e.date) === -1) {
        evDates.push(e.date);
      }
    });
  }
  var cruiseOver = evDates.length > 0 && evDates.every(dayIsPast);
  evDates = evDates.filter(function(d) { return !dayIsPast(d); });
  (function pickToday() {
    var now = new Date(Date.now() - 4 * 3600 * 1000);  // watch days start at 04:00
    var iso = now.getFullYear() + '-' + (now.getMonth() < 9 ? '0' : '') + (now.getMonth() + 1) + '-' +
      (now.getDate() < 10 ? '0' : '') + now.getDate();
    evDay = evDates.indexOf(iso) !== -1 ? iso : evDates[0] || null;
  })();

  // Stars the last sync moved to a new time or venue, by their new key.
  var movedTo = {};
  starChangeList().forEach(function(c) {
    if (c.kind === 'moved') {
      movedTo[starKey(c.title, c.to.date, c.to.time, c.to.venue)] = c;
    }
  });

  function isStarred(key) {
    return starChanges.hasOwnProperty(key) ? starChanges[key] : !!savedStars[key];
  }

  // Reserved marks (docs/DESIGN.md §7.3) travel with the stars under
  // slice.js reservedKey ('R|' + star key), so they go back the same way and
  // the latest change wins against the watch. Unstarring keeps the mark.
  function resKey(key) {
    return 'R|' + key;
  }

  function isReserved(key) {
    return isStarred(resKey(key));
  }

  function setMark(key, on) {
    if (on === !!savedStars[key]) {
      delete starChanges[key];
      delete starTimes[key];
    } else {
      starChanges[key] = on;
      starTimes[key] = Date.now();
    }
  }

  // Upcoming starred events that need a reservation and aren't marked.
  function needsReserving(e) {
    return e.reservation && !e.booked && isStarred(e.key) && !isReserved(e.key) &&
      !isFinished(e.date, e.time, e.minutes);
  }

  var toReserve = 0;

  function countToReserve() {
    toReserve = allEvents.filter(needsReserving).length;
  }

  // The reservation line under an event (§12.5): a chip and a button while
  // starred, a plain note when not.
  function resBlock(e) {
    if (!e || !e.reservation) {
      return '';
    }
    var name = esc(e.title);
    if (!isStarred(e.key)) {
      return '<div class="res"><span class="muted note">Reservation needed &middot; star it to track</span></div>';
    }
    if (isReserved(e.key)) {
      return '<div class="res"><span class="schip done">' + CHECK_SVG + 'Reserved</span><button class="textbtn" ' +
        'data-act="res" data-key="' + esc(e.key) + '" aria-label="Not reserved: ' + name + '">Not reserved</button></div>';
    }
    return '<div class="res"><span class="schip need">Reservation needed</span><button class="resbtn" data-act="res" ' +
      'data-key="' + esc(e.key) + '" aria-label="Mark reserved: ' + name + '">' + CHECK_SVG + 'Mark reserved</button></div>';
  }

  // Everything under an event row's title that changes with its star.
  function eventExtras(e) {
    return e ? resBlock(e) + eventTags(e) : '';
  }

  // Clash chips (docs/DESIGN.md §7.4) by event key and by personal entry
  // index, among upcoming starred events and timed entries. Worked out again
  // whenever stars or entries change.
  var clashes = {byKey: {}, byEntry: {}, count: 0};
  var BANG_SVG = '<svg viewBox="0 0 8 24" aria-hidden="true"><rect x="1" y="0" width="6" height="15" rx="2" ' +
    'fill="currentColor"/><rect x="1" y="18" width="6" height="6" rx="2" fill="currentColor"/></svg>';

  // Minutes on one clock for all days (after-midnight times count on the evening's date).
  function atMinutes(date, time) {
    if (!time || !date) {
      return null;
    }
    return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 60000 + dayMinutes(time);
  }

  // Free time between starred events, your own entries and booked orders, a
  // muted row in the Starred list (docs/DESIGN.md §12.5). 30 minutes or more.
  var FREE_MIN = 30;
  function freeGaps() {
    var items = [];
    allEvents.forEach(function(e) {
      if (isStarred(e.key) && e.time && !isFinished(e.date, e.time, e.minutes)) {
        items.push({date: e.date, at: atMinutes(e.date, e.time), minutes: e.minutes});
      }
    });
    personal.forEach(function(p) {
      if (p.time && !isFinished(p.date, p.time, p.minutes)) {
        items.push({date: p.date, at: atMinutes(p.date, p.time), minutes: p.minutes || 0});
      }
    });
    orders.forEach(function(o) {
      if (o.time && !isFinished(o.date, o.time, o.minutes)) {
        items.push({date: o.date, at: atMinutes(o.date, o.time), minutes: o.minutes || 0});
      }
    });
    return findGaps(items, FREE_MIN);
  }

  function gapRow(g) {
    return '<div class="gap">' + esc(dayLabel(g.date)) + ' &middot; Free ' + shortClock(hhmm(g.from)) + ' to ' +
      shortClock(hhmm(g.to)) + '</div>';
  }

  function updateClashes() {
    var items = [];
    allEvents.forEach(function(e) {
      if (isStarred(e.key) && e.time && !isFinished(e.date, e.time, e.minutes)) {
        items.push({at: atMinutes(e.date, e.time), minutes: e.minutes, title: e.title, time: e.time, key: e.key});
      }
    });
    personal.forEach(function(p, i) {
      if (p.time && !isFinished(p.date, p.time, p.minutes)) {
        items.push({at: atMinutes(p.date, p.time), minutes: p.minutes || 0, title: p.title, time: p.time, entry: i});
      }
    });
    var found = findClashes(items);
    clashes = {byKey: {}, byEntry: {}, count: 0};
    items.forEach(function(x, i) {
      var others = found[i];
      if (!others.length) {
        return;
      }
      var o = items[others[0]];
      var text = 'Clashes with ' + o.title + ' ' + shortClock(o.time) +
        (others.length > 1 ? ' +' + (others.length - 1) + ' more' : '');
      if (x.key !== undefined) {
        clashes.byKey[x.key] = text;
      } else {
        clashes.byEntry[x.entry] = text;
      }
      clashes.count++;
    });
    if (evDay === 'clashes' && !clashes.count) {
      evDay = 'starred';
    }
  }

  function clashChip(text) {
    return text ? '<span class="schip clash">' + BANG_SVG + '<span>' + esc(text) + '</span></span>' : '';
  }

  function clashTag(text) {
    return text ? '<span class="tags">' + clashChip(text) + '</span>' : '';
  }

  // "Hidden on watch" and the clash chip; the final-show tag (§7.5) is the
  // details line's first item instead (finalTag). Search finds events in
  // hidden categories too (docs/DESIGN.md §12.4); unless starred, they're marked.
  function eventTags(e) {
    var html = (hiddenOnWatch(e) && !isStarred(e.key) ? '<span class="schip hid">Hidden on watch</span>' : '') +
      clashChip(clashes.byKey[e.key]);
    return html ? '<span class="tags">' + html + '</span>' : '';
  }

  // The filled "Last chance" / "Only show" tag, an item of the details line (§7.5).
  function finalTag(e) {
    var fin = finals[e.key];
    return fin ? '<span class="ftag">' + (fin === 2 ? 'Only show' : 'Last chance') + '</span>' : '';
  }

  // A details line: items that wrap whole, each with its own separator dot
  // (the first dot of every line sits in the margin the .meta box clips).
  function metaLine(items) {
    items = items.filter(Boolean);
    return items.length ? '<span class="meta"><span class="mrow">' + items.map(function(b) {
      return '<span class="mi">' + b + '</span>';
    }).join('') + '</span></span>' : '';
  }

  function hiddenOnWatch(e) {
    return hidden.indexOf(e.cat[0]) !== -1 || hidden.indexOf(e.cat[0] + ' / ' + (e.cat[1] || '')) !== -1 ||
      (e.ages & ageHideMask()) !== 0;
  }

  function lengthText(e) {
    if (!e.minutes) {
      return '';
    }
    if (e.minutes >= 120 && e.time) {
      var end = (dayMinutes(e.time) + e.minutes) % 1440;
      return 'until ' + shortClock(hhmm(end));
    }
    return e.minutes + ' min';
  }

  // An event's notes behind a "Notes · 2 ▾" toggle, collapsed (§12.5).
  function notesBlock(e) {
    if (!e.notes || !e.notes.length) {
      return '';
    }
    return '<button class="notesbtn" data-act="notes" aria-expanded="false">Notes &middot; ' + e.notes.length +
      ' <span aria-hidden="true">&#9662;</span></button><ul class="notes" hidden>' +
      e.notes.map(function(n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
  }

  function eventRow(e, withDate) {
    var on = isStarred(e.key);
    var bits = [finalTag(e)];
    if (withDate) {
      bits.push(esc(dayLabel(e.date)));
    }
    if (e.excursion) {
      if (dayPortName(e.date)) {
        bits.push('Ashore &middot; ' + esc(dayPortName(e.date)));
      }
    } else if (e.venue) {
      bits.push(VS ? '<button class="vlink" data-act="venue" data-venue="' + esc(e.venue) + '">' + esc(e.venue) +
        '</button>' : esc(e.venue));
    }
    if (e.age) {
      bits.push(esc(e.age));
    }
    if (e.early) {
      bits.push(e.excursion && dayPortName(e.date) ? meetText(e) : 'Arrive ' + e.early + ' min early');
    }
    if (lengthText(e)) {
      bits.push(lengthText(e));
    }
    if (movedTo[e.key]) {
      var c = movedTo[e.key];
      bits.push('<span class="moved">Moved, was ' + (c.to.time !== c.time || c.to.date !== c.date ?
        esc(shortClock(c.time)) : esc(c.venue)) + '</span>');
    }
    return '<div class="ev"><span class="tm">' + shortClock(e.time) + '</span><span class="t"><b>' + esc(e.title) +
      '</b>' + metaLine(bits) + notesBlock(e) + eventExtras(e) + '</span>' +
      '<button class="star" data-act="star" data-key="' + esc(e.key) + '" aria-pressed="' + on + '" aria-label="' +
      (on ? 'Unstar ' : 'Star ') + esc(e.title) + '">' + STAR_SVG + '</button></div>';
  }

  function renderEvDays() {
    var q = !!searchText();
    $('evDays').hidden = q;
    $('evClear').hidden = !q;
    var lead = evDates.length ? [['starred', '&starf; Starred']] : [];
    if (toReserve || evDay === 'reserve') {
      lead.push(['reserve', 'To reserve &middot; ' + toReserve]);
    }
    if (clashes.count) {
      lead.push(['clashes', 'Clashes &middot; ' + clashes.count]);
    }
    $('evDays').innerHTML = lead.concat(evDates.map(function(d) {
      return [d, esc(dayLabel(d))];
    })).map(function(c) {
      return '<button class="fchip" data-day="' + c[0] + '" aria-pressed="' + (evDay === c[0]) + '">' + c[1] +
        '</button>';
    }).join('');
  }

  function entryForm() {
    var p = editing >= 0 ? personal[editing] : {title: '', venue: '', date: evDates.indexOf(evDay) !== -1 ? evDay : evDates[0],
                                                time: '', minutes: 0};
    var lengths = [[0, 'Not set'], [30, '30 min'], [45, '45 min'], [60, '1 hour'], [90, '1.5 hours'], [120, '2 hours'],
                   [180, '3 hours']];
    if (p.minutes && !lengths.some(function(l) { return l[0] === p.minutes; })) {
      lengths.push([p.minutes, p.minutes + ' min']);
    }
    return '<label for="peTitle">What</label><input id="peTitle" maxlength="63" placeholder="Dinner" value="' +
      esc(p.title) + '">' +
      '<label for="peVenue">Where</label><input id="peVenue" maxlength="31" placeholder="Main Dining Room" ' +
      'autocomplete="off" value="' + esc(p.venue) + '"><div class="sug" id="peSug" role="listbox" ' +
      'aria-label="Place suggestions"></div><div class="times"><div><label for="peDate">Day</label><select id="peDate">' +
      evDates.map(function(d) {
        return '<option value="' + d + '"' + (d === p.date ? ' selected' : '') + '>' + esc(dayLabel(d)) + '</option>';
      }).join('') + '</select></div><div><label for="peTime">Time</label><input type="time" id="peTime" value="' +
      esc(p.time || '') + '"></div></div>' +
      '<label for="peLen">Length</label><select id="peLen">' + lengths.map(function(l) {
        return '<option value="' + l[0] + '"' + (l[0] === (p.minutes || 0) ? ' selected' : '') + '>' + l[1] + '</option>';
      }).join('') + '</select>' +
      '<p class="help">A time before 4:00 AM counts as that night, after midnight. With a time, you get a reminder ' +
      'like starred events.</p><p class="help error" id="peErr"></p>' +
      '<div class="form-actions"><button class="pill filled" data-act="peSave">' + (editing >= 0 ? 'Update' : 'Add') +
      '</button><button class="pill tonal" data-act="peCancel">Cancel</button>' +
      (editing >= 0 ? '<button class="textbtn" data-act="peDelete">Delete entry</button>' : '') + '</div>';
  }

  function searchText() {
    return $('evSearch').value.trim().toLowerCase();
  }

  // A My entries row, a button that opens the entry's form.
  function entryRow(p, i, withDate, chip) {
    return '<button class="ev" data-act="peEdit" data-i="' + i + '"><span class="tm">' + shortClock(p.time) +
      '</span><span class="t"><b>' + esc(p.title) + '</b><span class="muted">' +
      [withDate ? esc(dayLabel(p.date)) : '', esc(p.venue), p.minutes ? p.minutes + ' min' : ''].filter(Boolean)
        .join(' &middot; ') + '</span>' + (chip ? '<span class="bchip pe">My entry</span>' : '') +
      clashTag(clashes.byEntry[i]) + '</span></button>';
  }

  function renderMine() {
    // Personal entries never need reserving, so the To reserve list leaves them
    // out. While searching they're in the results; only an open form stays here.
    if (!evDates.length || evDay === 'reserve' || (searchText() && editing === null)) {
      $('evMine').innerHTML = '';
      return;
    }
    var html = '<div class="mine"><div class="mine-head"><small>MY ENTRIES</small>' +
      (editing === null ? '<button class="addbtn" data-act="peAdd">+ Add</button>' : '') + '</div>';
    if (editing !== null) {
      html += entryForm();
    } else {
      var list = personal.map(function(p, i) { return {p: p, i: i}; }).filter(function(x) {
        var shown = evDay === 'starred' || (evDay === 'clashes' ? !!clashes.byEntry[x.i] : x.p.date === evDay);
        return shown && !isFinished(x.p.date, x.p.time, x.p.minutes);
      }).sort(function(a, b) {
        return a.p.date < b.p.date ? -1 : a.p.date > b.p.date ? 1 : dayMinutes(a.p.time) - dayMinutes(b.p.time);
      });
      html += list.length ? list.map(function(x) {
        return entryRow(x.p, x.i, evDates.indexOf(evDay) === -1, false);
      }).join('') : '<p class="muted">Dinner reservations, shows you booked, meet-ups. They show on the watch ' +
        'with a reminder.</p>';
    }
    $('evMine').innerHTML = html + '</div>';
  }

  // ---- From your booking (docs/DESIGN.md §12.5): booked excursions and
  // other timed orders from the sync tool's login data. Read-only: they are
  // starred on the watch and change only in the Royal app. Shown in the day
  // view, under Starred and in search results.
  var orders = S.orders || [];

  function orderRow(o, withDate) {
    var start = dayMinutes(o.time);
    var line = [withDate ? dayLabel(o.date) : '',
                o.meetBefore ? 'Meet ' + shortClock(hhmm((start - o.meetBefore + 1440) % 1440)) : '',
                o.minutes ? 'ends ' + shortClock(hhmm((start + o.minutes) % 1440)) : '',
                o.guests ? o.guests + (o.guests === 1 ? ' guest' : ' guests') : ''];
    return '<div class="ev"><span class="tm">' + shortClock(o.time) + '</span><span class="t"><b>' +
      esc(o.title) + '</b>' + (line.some(Boolean) ? '<span class="muted">' +
      line.filter(Boolean).map(esc).join(' &middot; ') + '</span>' : '') +
      '<span class="muted">' + (o.venue ? esc(o.venue) : 'Ashore &middot; ' + esc(o.port)) + '</span>' +
      '<span class="bchip">' + CHECK_SVG + 'Booked &middot; &starf; on the watch</span></span></div>';
  }

  // While searching, orders are in the results under their day (§12.5).
  function renderOrders() {
    var list = searchText() ? [] : orders.filter(function(o) {
      return !isFinished(o.date, o.time, o.minutes) && (evDay === 'starred' || o.date === evDay);
    });
    if (!evDates.length || !list.length) {
      $('evOrders').innerHTML = '';
      return;
    }
    var withDate = evDates.indexOf(evDay) === -1;
    $('evOrders').innerHTML = '<div class="fyb"><div class="mine-head"><small>FROM YOUR BOOKING</small></div>' +
      list.map(function(o) { return orderRow(o, withDate); }).join('') +
      '<p class="note">From the sync tool with login. Change it in the Royal app.</p></div>';
  }

  // ---- Booked activities and excursions: paid classes and experiences (escape room,
  // FlowRider lessons, tastings) come as many sessions each. Only the ones
  // picked here are starred and marked reserved, and only those reach the
  // watch (slice.js buildEvents) or show in the lists above.
  var showAllPaid = false;

  function paidProducts() {
    var byName = {};
    var list = [];
    allEvents.forEach(function(e) {
      // Shore excursions have their own cards (excursionCards).
      if (!e.paid || e.excursion || (isFinished(e.date, e.time, e.minutes) && !isStarred(e.key))) {
        return;
      }
      var id = e.title + '|' + e.venue;
      if (!byName[id]) {
        byName[id] = {title: e.title, venue: e.venue, price: e.price, sessions: []};
        list.push(byName[id]);
      }
      byName[id].sessions.push(e);
    });
    return list.sort(function(a, b) { return a.title < b.title ? -1 : a.title > b.title ? 1 : 0; });
  }

  function sessionLabel(e) {
    return dayLabel(e.date) + ' \u00b7 ' + shortClock(e.time);
  }

  function sessionSelect(p, current) {
    var picked = p.sessions.filter(function(e) { return isStarred(e.key); });
    return '<select data-act="bkPick" data-from="' + esc(current ? current.key : '') + '" aria-label="' +
      (current ? 'Session of ' : 'Pick a session of ') + esc(p.title) + '">' +
      (current ? '' : '<option value="">' + (picked.length ? 'Another session\u2026' : 'Pick a session\u2026') +
        '</option>') +
      p.sessions.filter(function(e) {
        return e === current || (!isStarred(e.key) && !isFinished(e.date, e.time, e.minutes));
      }).map(function(e) {
        return '<option value="' + esc(e.key) + '"' + (e === current ? ' selected' : '') + '>' +
          esc(sessionLabel(e)) + '</option>';
      }).join('') + '</select>';
  }

  // ---- Shore excursions (docs/DESIGN.md §12.5): one card per port day
  // with a Pick button per session. Picking stars it and marks it reserved,
  // like an activity's session; the watch shows it at the port, Ashore.
  function dayPortName(date) {
    for (var i = 0; i < itinerary.length; i++) {
      if (itinerary[i].date === date) {
        var it = effective(itinerary[i]);
        return it.type === 'CRUISING' ? '' : shortPort(it.port);
      }
    }
    return '';
  }

  // "Meet 9:00a", from the arrive-early minutes ("Arrive by 9:00a" on a sea
  // day, where these are ship tours and classes, as on the watch).
  function meetText(e) {
    return (dayPortName(e.date) ? 'Meet ' : 'Arrive by ') +
      shortClock(hhmm((dayMinutes(e.time) - e.early + 1440) % 1440));
  }

  // "2 h 30", "4 h", "15 min".
  function hoursText(m) {
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 : '');
  }

  // "Meet 9:00a · 2 h 30 · Ages 6+"; an all-day rental (no length) "All day from 9:00a".
  function excursionSub(e) {
    if (!e.minutes && e.time) {
      return metaLine(['All day from ' + esc(shortClock(e.time)), esc(e.age || '')]);
    }
    return metaLine([e.early ? esc(meetText(e)) : '', e.minutes ? esc(hoursText(e.minutes)) : '', esc(e.age || '')]);
  }

  // "DAY 4 · NASSAU · SHORE EXCURSIONS"
  function excursionHead(date) {
    var n = -1;
    itinerary.forEach(function(d, i) {
      if (d.date === date) {
        n = i;
      }
    });
    var port = dayPortName(date);
    return [n === -1 ? dayLabel(date) : 'Day ' + (n + 1), port || 'Sea day', port ? 'Shore excursions' : 'Tours']
      .filter(Boolean)
      .map(function(b) { return esc(b.toUpperCase()); }).join(' &middot; ');
  }

  // The day view shows that day's sessions; Starred shows the picked ones.
  function excursionCards() {
    var byDate = {};
    var dates = [];
    allEvents.forEach(function(e) {
      if (!e.excursion || e.booked || (evDay !== 'starred' && e.date !== evDay)) {
        return;
      }
      var picked = isStarred(e.key);
      if (evDay === 'starred' ? !picked : (isFinished(e.date, e.time, e.minutes) && !picked)) {
        return;
      }
      if (!byDate[e.date]) {
        byDate[e.date] = [];
        dates.push(e.date);
      }
      byDate[e.date].push(e);
    });
    return dates.map(function(date, i) {
      var list = byDate[date];
      return '<div class="booked"><div class="mine-head"><small>' + excursionHead(date) + '</small></div>' +
        (i === 0 ? '<p class="muted">Pick the sessions you booked in the Royal app. Picked ones are ' +
          'starred and go to your watch; the rest stay off it.</p>' : '') +
        list.map(function(e) {
          var on = isStarred(e.key);
          return '<div class="xs"><span class="tm">' + shortClock(e.time) + '</span><span class="t"><b>' +
            esc(e.title) + '</b>' + excursionSub(e) + '</span>' +
            '<button class="xpick' + (on ? ' on' : '') + '" data-act="xPick" data-key="' + esc(e.key) +
            '" aria-pressed="' + on + '" aria-label="' + (on ? 'Unpick ' : 'Pick ') + esc(e.title) + ' ' +
            esc(shortClock(e.time)) + '">' + (on ? CHECK_SVG + 'Picked' : 'Pick') + '</button></div>';
        }).join('') + '</div>';
    }).join('');
  }

  function renderBooked() {
    var shownDay = evDates.length && !searchText() && (evDay === 'starred' || evDates.indexOf(evDay) !== -1);
    var excursions = shownDay ? excursionCards() : '';
    var products = shownDay ? paidProducts() : [];
    if (!products.length) {
      $('evBooked').innerHTML = excursions;
      return;
    }
    var booked = products.filter(function(p) { return p.sessions.some(function(e) { return isStarred(e.key); }); });
    var rest = products.filter(function(p) { return booked.indexOf(p) === -1; });
    var shown = booked.concat(showAllPaid ? rest : []);
    var html = '<div class="booked"><div class="mine-head"><small>BOOKED ACTIVITIES' +
      (booked.length ? ' &middot; ' + booked.length : '') + '</small></div>';
    if (!booked.length) {
      html += '<p class="muted">Paid classes and experiences you booked. Pick your session and it shows on the ' +
        'watch with a reminder; the other sessions stay off it.</p>';
    }
    html += shown.map(function(p) {
      var picked = p.sessions.filter(function(e) { return isStarred(e.key); });
      var open = p.sessions.some(function(e) { return !isStarred(e.key) && !isFinished(e.date, e.time, e.minutes); });
      var sub = [typeof p.price === 'number' ? '$' + p.price : '', p.venue].filter(Boolean).map(esc).join(' &middot; ');
      return '<div class="bk"><b>' + esc(p.title) + '</b><span class="muted">' + sub + '</span>' +
        picked.map(function(e) {
          return '<div class="sess">' + sessionSelect(p, e) + '<button class="rm" data-act="bkRemove" data-key="' +
            esc(e.key) + '" aria-label="Not booked: ' + esc(p.title) + ' ' + esc(sessionLabel(e)) + '">&times;</button></div>';
        }).join('') + (open ? '<div class="sess">' + sessionSelect(p, null) + '</div>' : '') + '</div>';
    }).join('');
    if (rest.length) {
      html += '<button class="textbtn" data-act="bkMore">' + (showAllPaid ? 'Show booked only' :
        (booked.length ? 'Show ' + rest.length + ' more' : 'Show all ' + rest.length)) + '</button>';
    }
    $('evBooked').innerHTML = excursions + html + '</div>';
  }

  // Booking a session stars it and marks it reserved; unbooking clears both.
  function setBooked(key, on) {
    setMark(key, on);
    setMark(resKey(key), on);
  }

  $('evBooked').addEventListener('change', function(ev) {
    var s = ev.target.closest('[data-act=bkPick]');
    if (!s || !s.value) {
      return;
    }
    var from = s.getAttribute('data-from');
    if (from) {
      setBooked(from, false);
    }
    setBooked(s.value, true);
    renderEvents();
  });

  $('evBooked').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-act]');
    if (!b) {
      return;
    }
    if (b.getAttribute('data-act') === 'bkRemove') {
      setBooked(b.getAttribute('data-key'), false);
    } else if (b.getAttribute('data-act') === 'xPick') {
      setBooked(b.getAttribute('data-key'), !isStarred(b.getAttribute('data-key')));
    } else if (b.getAttribute('data-act') === 'bkMore') {
      showAllPaid = !showAllPaid;
    } else {
      return;
    }
    renderEvents();
  });

  // "DAY 3 · ST. THOMAS · MON MAR 8" over a day's search results.
  function dayHead(date) {
    var n = -1;
    itinerary.forEach(function(d, i) {
      if (d.date === date) {
        n = i;
      }
    });
    var dt = dateObj(date);
    var bits = [DAYS[dt.getDay()] + ' ' + MONTHS[dt.getMonth()] + ' ' + dt.getDate()];
    if (n !== -1) {
      var it = effective(itinerary[n]);
      bits.unshift('Day ' + (n + 1), it.type === 'CRUISING' ? 'Sea day' : shortPort(it.port) || typeName(it.type));
    }
    return bits.map(function(b) { return esc(b.toUpperCase()); }).join(' &middot; ');
  }

  // Search (docs/DESIGN.md §12.5): every day's events, the booked
  // orders and My entries, grouped under day headers. Events in hidden
  // categories are found too (marked in eventTags).
  function searchResults(q) {
    // A venue's name also finds events listed under its other names.
    var qVenue = VS ? V.lookup(vTable, q) : null;
    var items = [];
    allEvents.forEach(function(e) {
      if (e.finished === undefined) {
        e.finished = isFinished(e.date, e.time, e.minutes);
      }
      // Paid sessions only once picked; an excursion in login data is under its day's orders.
      if (e.finished || (e.paid && !isStarred(e.key)) || e.booked) {
        return;
      }
      if (e.search.indexOf(q) !== -1 || (qVenue !== null && vCanon[e.venue] === qVenue)) {
        items.push({date: e.date, time: e.time, ev: e});
      }
    });
    orders.forEach(function(o) {
      if (!isFinished(o.date, o.time, o.minutes) && (o.title + ' ' + o.port).toLowerCase().indexOf(q) !== -1) {
        items.push({date: o.date, time: o.time, order: o});
      }
    });
    personal.forEach(function(p, i) {
      if (!isFinished(p.date, p.time, p.minutes) && (p.title + ' ' + p.venue).toLowerCase().indexOf(q) !== -1) {
        items.push({date: p.date, time: p.time, entry: p, i: i});
      }
    });
    if (!items.length) {
      return '<div class="card"><p class="muted">No events match.</p></div>';
    }
    items.sort(function(a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : dayMinutes(a.time) - dayMinutes(b.time);
    });
    var dates = [];
    items.forEach(function(x) {
      if (dates.indexOf(x.date) === -1) {
        dates.push(x.date);
      }
    });
    var html = '<p class="scount">' + items.length + (items.length === 1 ? ' event' : ' events') + ' on ' +
      dates.length + (dates.length === 1 ? ' day' : ' days') + ' &middot; all days</p>';
    var cur = null;
    var shown = items.slice(0, 150);
    shown.forEach(function(x) {
      if (x.date !== cur) {
        html += (cur === null ? '' : '</div>') + '<div class="dhead">' + dayHead(x.date) + '</div><div class="ev-list">';
        cur = x.date;
      }
      html += x.ev ? eventRow(x.ev, false) : x.order ? orderRow(x.order, false) : entryRow(x.entry, x.i, false, true);
    });
    html += '</div>';
    if (items.length > shown.length) {
      html += '<p class="help">Showing the first ' + shown.length + ' of ' + items.length + '. Type more to narrow ' +
        'it down.</p>';
    }
    return html;
  }

  function renderEvList() {
    var q = searchText();
    var html = '';
    if (cruiseOver) {
      html = '<div class="card"><h2>Your cruise has ended</h2><p class="muted">Past days are hidden.</p></div>';
    } else if (!evDates.length) {
      html = '<div class="card hero"><h2>No cruise data yet</h2><p>Download your sailing on the Cruise screen to ' +
        'browse and star events.</p></div>';
    } else if (q) {
      html = '<div class="sres">' + searchResults(q) + '</div>';
    } else if (!allEvents.length) {
      html = '<div class="card"><h2>Schedule not published yet</h2><p class="muted">Royal usually publishes it ' +
        'about two weeks before sailing. Download again then. You can add your own entries now.</p></div>';
    } else {
      var list;
      var hiddenCount = 0;
      var finishedCount = 0;
      var upcoming = allEvents.filter(function(e) {
        if (e.finished === undefined) {
          e.finished = isFinished(e.date, e.time, e.minutes);
        }
        if (e.finished && e.date === evDay) {
          finishedCount++;
        }
        // Paid sessions only once picked; an excursion in login data is under FROM YOUR BOOKING.
        return !e.finished && (!e.paid || isStarred(e.key)) && !e.booked;
      });
      if (evDay === 'starred') {
        list = upcoming.filter(function(e) { return isStarred(e.key); });
      } else if (evDay === 'reserve') {
        // Marked rows stay until the next visit, so a mark can be undone.
        list = upcoming.filter(function(e) { return needsReserving(e) || shownToReserve[e.key]; });
        list.forEach(function(e) { shownToReserve[e.key] = true; });
      } else if (evDay === 'clashes') {
        list = upcoming.filter(function(e) { return !!clashes.byKey[e.key]; });
      } else {
        list = upcoming.filter(function(e) {
          if (e.date !== evDay) {
            return false;
          }
          if (hiddenOnWatch(e) && !isStarred(e.key)) {
            hiddenCount++;
            return false;
          }
          return true;
        });
      }
      var shown = list.slice(0, 150);
      var gapAt = evDay === 'starred' ? freeGaps() : [];
      html = shown.length ? '<div class="ev-list">' + shown.map(function(e) {
        var row = eventRow(e, evDates.indexOf(evDay) === -1);
        var at = e.time ? atMinutes(e.date, e.time) : null;
        var before = '';
        while (at !== null && gapAt.length && gapAt[0].from < at) {
          before += gapRow(gapAt.shift());
        }
        return before + row;
      }).join('') + gapAt.map(gapRow).join('') + '</div>' : '<div class="card"><p class="muted">' + (evDay === 'clashes' ? 'No clashes left.' :
        evDay === 'reserve' ? 'Every starred event that needs a reservation is marked reserved.' : evDay === 'starred' ? 'Nothing starred coming up. Tap the star next to an event, here or on the watch ' +
          '(hold Select).' : 'No events this day.') + '</p></div>';
      if (list.length > shown.length) {
        html += '<p class="help">Showing the first ' + shown.length + ' of ' + list.length + '. Search to narrow it down.</p>';
      }
      if (hiddenCount) {
        html += '<p class="help">' + hiddenCount + ' more in categories hidden under Filters.</p>';
      }
      var lost = starChangeList().filter(function(c) { return c.kind !== 'moved'; });
      if (evDay === 'starred' && lost.length) {
        html = '<div class="card warn"><h2>Changed since your last sync</h2>' + lost.map(function(c) {
          return '<div class="chg"><b>' + esc(c.title) + '</b><span>' + esc(starChangeText(c)) + '</span></div>';
        }).join('') + '</div>' + html;
      }
      if (finishedCount) {
        html = '<p class="help" style="margin:0 2px 8px">' + finishedCount + ' finished event' +
          (finishedCount === 1 ? ' is' : 's are') + ' hidden.</p>' + html;
      }
    }
    $('evList').innerHTML = html;
  }

  var shownToReserve = {};  // rows on the To reserve list, kept while it is open

  function renderEvents() {
    countToReserve();
    updateClashes();
    renderEvDays();
    renderOrders();
    renderMine();
    renderBooked();
    renderEvList();
  }

  // Searching hides the day chips (§12.5); clearing the field goes back to the
  // day view. An open entry form is left alone so nothing typed is lost.
  $('evSearch').addEventListener('input', function() {
    renderEvDays();
    renderOrders();
    if (editing === null) {
      renderMine();
    }
    renderBooked();
    renderEvList();
  });

  $('evClear').addEventListener('click', function(ev) {
    ev.preventDefault();
    $('evSearch').value = '';
    renderEvents();
    $('evSearch').focus();
  });

  $('evDays').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-day]');
    if (b) {
      evDay = b.getAttribute('data-day');
      shownToReserve = {};
      $('evSearch').value = '';
      renderEvents();
    }
  });

  $('evList').addEventListener('click', function(ev) {
    var pb = ev.target.closest('[data-act=peEdit]');
    if (pb) {
      editing = +pb.getAttribute('data-i');
      renderMine();
      $('evMine').scrollIntoView();
      $('peTitle').focus();
      return;
    }
    var nb = ev.target.closest('[data-act=notes]');
    if (nb) {
      var open = nb.getAttribute('aria-expanded') !== 'true';
      nb.setAttribute('aria-expanded', String(open));
      nb.lastChild.innerHTML = open ? '&#9652;' : '&#9662;';
      nb.nextElementSibling.hidden = !open;
      return;
    }
    var vb = ev.target.closest('[data-act=venue]');
    if (vb) {
      openVenue(vCanon[vb.getAttribute('data-venue')] || vb.getAttribute('data-venue'), 'events', null);
      return;
    }
    var rb = ev.target.closest('[data-act=res]');
    var b = rb || ev.target.closest('[data-act=star]');
    if (!b) {
      return;
    }
    var key = b.getAttribute('data-key');
    if (rb) {
      setMark(resKey(key), !isReserved(key));
    } else {
      var on = !isStarred(key);
      setMark(key, on);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', (on ? 'Unstar ' : 'Star ') + b.closest('.ev').querySelector('b').textContent);
    }
    // Clash chips and the reservation line change with the star; rows stay put
    // so a change can be undone.
    countToReserve();
    updateClashes();
    renderEvDays();
    renderMine();
    renderBooked();
    Array.prototype.forEach.call($('evList').querySelectorAll('[data-act=star]'), function(sb) {
      var t = sb.closest('.ev').querySelector('.t');
      Array.prototype.forEach.call(t.querySelectorAll('.tags,.res'), function(old) { t.removeChild(old); });
      t.insertAdjacentHTML('beforeend', eventExtras(evByKey[sb.getAttribute('data-key')]));
    });
  });

  // Where: offer ship places as it's typed (venue table, the owner's edits and
  // the schedule's own venue names), so it matches what directions know.
  function placeNames() {
    var t = S.venues ? S.venues.table : {venues: {}, aliases: {}};
    return Object.keys(t.venues || {}).concat(schedV.names.filter(Boolean));
  }

  function showPlaceSuggestions() {
    var box = $('peSug');
    var list = V.suggest(placeNames(), $('peVenue').value, 6);
    box.innerHTML = list.map(function(n) {
      return '<button type="button" role="option" data-act="peSug" data-v="' + esc(n) + '">' + esc(n) + '</button>';
    }).join('');
  }

  $('evMine').addEventListener('input', function(ev) {
    if (ev.target.id === 'peVenue') {
      showPlaceSuggestions();
    }
  });

  $('evMine').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-act]');
    if (!b) {
      return;
    }
    if (b.getAttribute('data-act') === 'peSug') {
      $('peVenue').value = b.getAttribute('data-v').slice(0, 31);
      $('peSug').innerHTML = '';
      return;
    }
    switch (b.getAttribute('data-act')) {
      case 'peAdd':
        editing = -1;
        break;
      case 'peEdit':
        editing = +b.getAttribute('data-i');
        break;
      case 'peCancel':
        editing = null;
        break;
      case 'peDelete':
        personal.splice(editing, 1);
        editing = null;
        break;
      case 'peSave':
        var p = {title: $('peTitle').value.trim(), venue: $('peVenue').value.trim(), date: $('peDate').value,
                 time: $('peTime').value || null, minutes: +$('peLen').value || 0};
        if (!p.title) {
          $('peErr').textContent = 'Give it a name.';
          $('peTitle').focus();
          return;
        }
        if (editing >= 0) {
          personal[editing] = p;
        } else {
          personal.push(p);
        }
        editing = null;
        break;
      default:
        return;
    }
    renderEvents();  // entries can clash with starred events
    if (editing !== null) {
      $('peTitle').focus();
    }
  });

  // ---- Cruise > Ship venues: the built-in venue table with the owner's edits
  // (docs/DESIGN.md §12.2). V holds the rules shared with the phone
  // (venues.js venueLib); edits for this ship go back whole in the result.
  var VS = S.venues || null;
  var vTable = VS ? VS.table : {venues: {}, aliases: {}};
  var vOver = VS ? JSON.parse(JSON.stringify(VS.overrides || {})) : {};
  var vChanged = false;
  var vFilter = 'all';     // all | check | edited
  var vGroup = 'area';     // area | deck
  var vCur = null;         // name of the venue being edited
  var vQueue = null;       // review mode: the venues to check, fixed when it starts
  var vFrom = 'venues';    // where Back goes from the edit screen: venues | events
  var vCanon = {};         // schedule venue name -> table name (or itself)
  // Venues of onboard events only: a shore excursion's venue is its port.
  var schedVenues = [];
  allEvents.forEach(function(e) {
    if (!e.excursion && schedVenues.indexOf(e.venue) === -1) {
      schedVenues.push(e.venue);
    }
  });
  schedVenues.forEach(function(n) { vCanon[n] = V.lookup(vTable, n, schedV.codes[n]) || n; });
  var PIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12z"/>' +
    '<circle cx="12" cy="9" r="2.5"/></svg>';
  var CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  var CHEVRON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  var BADGES = {
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 ' +
      '2c-1 .6-1.5 1.2-1.5 2.5M12 17h.01"/></svg>Check',
    edited: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>Edited',
    add: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add'
  };
  var ARROWS = {
    '1': '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M6 18.5v-17M1.5 6.5L6 1.5l4.5 5"/></svg>',
    '-1': '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M6 1.5v17M1.5 13.5L6 18.5l4.5-5"/></svg>'
  };

  function vList() {
    return V.entries(vTable, vOver, schedVenues, schedV.codes);
  }

  function vEntry(name) {
    var list = vList();
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === name) {
        return list[i];
      }
    }
    return V.resolve(name, vTable.venues[name] || null, vOver[name]);
  }

  function cabin() {
    return V.cabinDeck($('deck').value);
  }

  function renderVenueCard() {
    if (!VS) {
      $('venueCard').innerHTML = '';
      return;
    }
    var c = V.counts(vList());
    var html = '<div class="card"><div class="vhead"><span class="vicon">' + PIN_SVG + '</span><div><h2>Ship venues</h2>' +
      '<p class="muted">Deck, fore/mid/aft and area for each venue</p></div></div>';
    if (!c.venues) {
      html += '<p class="muted" style="margin-top:12px">Venues show up here once Royal publishes the activity ' +
        'schedule.</p>';
    } else {
      html += '<div class="stats"><div class="stat"><b>' + c.venues + '</b><span>venues</span></div>' +
        '<div class="stat out"><b>' + c.toCheck + '</b><span>to check</span></div>' +
        '<div class="stat warn"><b>' + c.edited + '</b><span>edited by you</span></div></div><div class="actions">' +
        (c.toCheck ? '<button class="pill filled" data-act="review">Review ' + c.toCheck + '</button>' : '') +
        '<button class="textbtn pad" data-act="all">All venues</button></div>';
    }
    $('venueCard').innerHTML = html + '</div>';
  }

  $('venueCard').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-act]');
    if (b && b.getAttribute('data-act') === 'review') {
      startReview();
    } else if (b) {
      openList();
    }
  });

  function openList() {
    show('venues', 'Ship venues');
    renderVenues();
  }

  function startReview() {
    var queue = V.reviewQueue(vList());
    if (queue.length) {
      openVenue(queue[0], 'venues', queue);
    }
  }

  function badge(v) {
    var kind = v.blank ? 'add' : v.toCheck ? 'check' : v.isEdited ? 'edited' : '';
    return kind ? '<span class="badge ' + kind + '">' + BADGES[kind] + '</span>' : '';
  }

  function vRow(target, name, sub, extra) {
    return '<button class="vrow" data-venue="' + esc(target) + '"><span class="t"><b>' + esc(name) + '</b>' +
      '<span class="muted">' + esc(sub) + '</span></span>' + extra + CHEVRON_SVG + '</button>';
  }

  function renderVenues() {
    var list = vList();
    var c = V.counts(list);
    var q = V.norm($('vSearch').value);
    $('vChips').innerHTML = [['all', 'All'], ['check', 'To check &middot; ' + c.toCheck],
                             ['edited', 'Edited &middot; ' + c.edited]].map(function(f) {
      return '<button class="fchip" data-f="' + f[0] + '" aria-pressed="' + (vFilter === f[0]) + '">' + f[1] + '</button>';
    }).join('');
    Array.prototype.forEach.call($('vGroup').querySelectorAll('button'), function(b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === vGroup));
    });
    var aliases = Object.keys(vTable.aliases);
    function matches(v) {
      return !q || V.norm(v.name).indexOf(q) !== -1 || aliases.some(function(a) {
        return vTable.aliases[a] === v.name && V.norm(a).indexOf(q) !== -1;
      });
    }
    var shown = list.filter(function(v) {
      return (vFilter === 'all' || (vFilter === 'check' ? v.toCheck : v.isEdited)) && matches(v);
    });
    var html = V.groups(shown, vGroup).map(function(g) {
      return '<div class="vgroup"><div class="vgh"><h3>' + esc(g.title) + '</h3><span>' + g.rows.length +
        (g.rows.length === 1 ? ' venue' : ' venues') + '</span></div><div class="vbox">' + g.rows.map(function(v) {
          // Other names Royal uses for a venue sit under it and open it.
          return vRow(v.name, v.name, V.subLine(v, vGroup), badge(v)) + (vFilter !== 'all' ? '' :
            aliases.filter(function(a) { return vTable.aliases[a] === v.name; }).map(function(a) {
              return vRow(v.name, a, 'Same as ' + v.name, '');
            }).join(''));
        }).join('') + '</div></div>';
    }).join('');
    $('vList').innerHTML = html || '<p class="empty">' + (q ? 'No venues match. Venues that aren\'t in the table yet ' +
      'show up under "To check" once an event uses them.' : vFilter === 'check' ? 'Nothing to check. Every venue ' +
      'is confirmed or edited.' : 'You haven\'t edited any venues.') + '</p>';
    $('vFab').hidden = !c.toCheck;
    $('vFab').innerHTML = CHECK_SVG + 'Review ' + c.toCheck;
  }

  $('vSearch').addEventListener('input', renderVenues);
  $('vChips').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-f]');
    if (b) {
      vFilter = b.getAttribute('data-f');
      renderVenues();
    }
  });
  $('vGroup').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-v]');
    if (b) {
      vGroup = b.getAttribute('data-v');
      renderVenues();
    }
  });
  $('vList').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-venue]');
    if (b) {
      openVenue(b.getAttribute('data-venue'), 'venues', null);
    }
  });
  $('vFab').addEventListener('click', startReview);

  // ---- Edit one venue
  function openVenue(name, from, queue) {
    vCur = name;
    vFrom = from;
    vQueue = queue;
    show('venueEdit', name);
    renderVenueEdit();
  }

  function builtInText(v, f) {
    var b = v.builtIn;
    var value = f === 'deck' ? (b.decks.length ? V.deckList(b.decks) : 'none') : b[f];
    return value || 'none';
  }

  function fieldStatus(v, f) {
    if (v.edited[f]) {
      return v.builtIn ? '<div class="fstat"><span class="schip edited">Edited &middot; built-in ' +
        esc(builtInText(v, f)) + '</span><button class="textbtn" data-act="reset" data-f="' + f + '">Reset</button></div>' :
        '<p class="fstat">Added by you</p>';
    }
    if (v.check[f]) {
      return '<div class="fstat"><span class="schip check">Check &middot; not confirmed on deck plans</span>' +
        '<button class="textbtn" data-act="ok" data-f="' + f + '">Looks right</button></div>';
    }
    return '<p class="fstat">' + (!v.builtIn ? 'Not in the table yet' :
      'Built-in value' + (v.confirmed[f] ? ' &middot; you confirmed it' : '')) + '</p>';
  }

  function renderVenueEdit() {
    var v = vEntry(vCur);
    var ashore = v.neighborhood === V.ASHORE;
    var html = '';
    if (!ashore) {
      var decks = v.decks.length ? v.decks : [null];
      html += '<div class="card fcard"><div class="fhead"><b>Deck</b><span>The deck you walk in on</span></div>' +
        decks.map(function(d, i) {
          return '<div class="stepper vstep"><button data-act="step" data-i="' + i + '" data-v="-1" ' +
            'aria-label="Deck down">&minus;</button><input type="number" inputmode="numeric" min="1" max="18" ' +
            'data-i="' + i + '" value="' + (d === null ? '' : d) + '" aria-label="' +
            (decks.length > 1 ? 'Entrance ' + (i + 1) + ' deck' : 'Deck') + '"' + (v.edited.deck ? ' class="edited"' : '') +
            '><button data-act="step" data-i="' + i + '" data-v="1" aria-label="Deck up">+</button>' +
            (decks.length > 1 ? '<button class="xbtn" data-act="remove" data-i="' + i + '" aria-label="Remove this ' +
              'entrance">&times;</button>' : '') + '</div>';
        }).join('') +
        (v.decks.length && v.decks.length < 6 ? '<button class="textbtn" data-act="add">+ Add entrance</button>' : '') +
        fieldStatus(v, 'deck') + '</div>';
      html += '<div class="card fcard"><div class="fhead"><b>Position</b>' +
        (v.position ? '' : '<span>None: runs the length of the ship</span>') + '</div><div class="seg">' +
        V.POSITIONS.map(function(p) {
          return '<button data-act="pos" data-v="' + p + '" aria-pressed="' + (v.position === p) + '"' +
            (v.edited.position ? ' class="edited"' : '') + '>' + p + '</button>';
        }).join('') + '</div>' + fieldStatus(v, 'position') + '</div>';
    }
    html += '<div class="card fcard"><div class="fhead"><b>Neighborhood</b></div><div class="achips">' +
      V.AREAS.concat([V.ASHORE]).map(function(a) {
        return '<button class="fchip' + (v.edited.neighborhood ? ' edited' : '') + '" data-act="area" data-v="' + esc(a) +
          '" aria-pressed="' + (v.neighborhood === a) + '">' + esc(a) + '</button>';
      }).join('') + '</div>' + fieldStatus(v, 'neighborhood') + '</div>';

    var cab = cabin();
    var w = V.watchLines(v, cab);
    html += '<div class="wprev" aria-label="Watch preview"><small>ON YOUR PEBBLE TIME 2</small>';
    if (!w.loc) {
      html += '<span class="note">Add a deck to show where it is.</span>';
    } else {
      html += '<b>' + esc(w.loc) + '</b>';
      if (w.rel) {
        html += '<span>' + (ARROWS[String(w.rel.dir)] || '') + esc(w.rel.text) + '</span>';
      } else if (!ashore && cab === null) {
        html += '<span class="note">Enter your deck under Me to see how far it is from your cabin.</span>';
      }
    }
    html += '</div>';
    if (allEvents.some(function(e) { return vCanon[e.venue] === v.name; })) {
      html += '<button class="textbtn pad" data-act="events">Show events at this venue</button>';
    }
    $('vEdit').innerHTML = html;

    var pos = vQueue ? vQueue.indexOf(vCur) : -1;
    $('subtitle').textContent = pos !== -1 ? (pos + 1) + ' of ' + vQueue.length + ' to check' : '';
    $('vResetAll').textContent = v.builtIn ? 'Reset all to built-in' : 'Clear details';
    $('vResetAll').disabled = !vOver[vCur];
    $('vNext').innerHTML = (pos !== -1 && pos + 1 < vQueue.length ? 'Next' : 'Done') + CHEVRON_SVG;
  }

  // The venue's edits, created on first change.
  function editOver() {
    vChanged = true;
    vOver[vCur] = vOver[vCur] || {};
    return vOver[vCur];
  }

  function setDecks(decks) {
    V.setField(editOver(), vEntry(vCur).builtIn, 'deck', decks.filter(function(d) { return d !== null; }));
  }

  function clampDeck(d) {
    return Math.max(1, Math.min(18, d));
  }

  function venueEdited() {
    if (vOver[vCur] && !Object.keys(vOver[vCur]).length) {
      delete vOver[vCur];
    }
    renderVenueEdit();
  }

  $('vEdit').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-act]');
    if (!b) {
      return;
    }
    var v = vEntry(vCur);
    var decks = v.decks.length ? v.decks.slice() : [null];
    var i = +b.getAttribute('data-i');
    var value = b.getAttribute('data-v');
    switch (b.getAttribute('data-act')) {
      case 'step':
        decks[i] = decks[i] === null ? (cabin() || 5) : clampDeck(decks[i] + (+value));
        setDecks(decks);
        break;
      case 'add':
        var next = decks[decks.length - 1] + 1;
        while (decks.indexOf(next) !== -1 || next > 18) {
          next = next > 18 ? 1 : next + 1;
        }
        decks.push(next);
        setDecks(decks);
        break;
      case 'remove':
        decks.splice(i, 1);
        setDecks(decks);
        break;
      case 'pos':
        V.setField(editOver(), v.builtIn, 'position', v.position === value ? null : value);
        break;
      case 'area':
        V.setField(editOver(), v.builtIn, 'neighborhood', v.neighborhood === value ? null : value);
        break;
      case 'reset':
        V.resetField(editOver(), v.builtIn, b.getAttribute('data-f'));
        break;
      case 'ok':
        V.confirm(editOver(), b.getAttribute('data-f'));
        break;
      case 'events':
        goTo('events');
        $('evSearch').value = v.name;
        renderEvents();
        return;
      default:
        return;
    }
    venueEdited();
  });

  $('vEdit').addEventListener('change', function(ev) {
    var input = ev.target.closest('input[data-i]');
    if (!input) {
      return;
    }
    var v = vEntry(vCur);
    var decks = v.decks.length ? v.decks.slice() : [null];
    var n = parseInt(input.value, 10);
    decks[+input.getAttribute('data-i')] = isNaN(n) ? null : clampDeck(n);
    setDecks(decks);
    venueEdited();
  });

  $('vResetAll').addEventListener('click', function() {
    vChanged = true;
    delete vOver[vCur];
    renderVenueEdit();
  });

  function leaveVenue() {
    if (vFrom === 'events') {
      goTo('events');
    } else {
      openList();
    }
  }

  $('vNext').addEventListener('click', function() {
    var pos = vQueue ? vQueue.indexOf(vCur) : -1;
    if (pos !== -1 && pos + 1 < vQueue.length) {
      openVenue(vQueue[pos + 1], vFrom, vQueue);
    } else {
      leaveVenue();
    }
  });

  $('back').addEventListener('click', function() {
    if ($('venueEdit').classList.contains('active')) {
      leaveVenue();
    } else if ($('help').classList.contains('active')) {
      goTo('me');
    } else {
      goTo('cruise');
    }
  });

  // ---- Me
  // Stateroom, Deck, Nearest stairs and Muster fill themselves from the booking,
  // the cabin table and the ship map; a hand edit is kept and never refilled
  // (docs/DESIGN.md §12.6). me.src remembers each field's source.
  var me = S.me || {};
  var MR = S.meRef || {decks: [], booking: {}, generic: [], dining: []};
  var ME_FIELDS = ['stateroom', 'deck', 'stairs', 'muster', 'dining'];
  var ME_LISTS = ['deck', 'stairs', 'dining'];  // drop-downs
  var SRC_NAME = {booking: 'booking', cabin: 'cabin table', map: 'ship map'};
  var meEdited = {};
  $('clockNote').value = me.clockNote || '';

  function deckNo(text) {
    return V.cabinDeck(text);
  }

  function roomCabin() {
    return MR.cabins ? CL.find(MR.cabins, $('stateroom').value) : null;
  }

  // What would fill a field now: {value, src} or null.
  function meAuto(f) {
    var b = MR.booking || {};
    if (f === 'stateroom') {
      // A booking without a cabin (a guarantee) still says something: none yet,
      // so a typed cabin shows as Edited with Use booking to clear it.
      return b.stateroom || b.found ? {value: b.stateroom || '', src: 'booking'} : null;
    }
    if (f === 'muster') {
      return b.muster ? {value: b.muster, src: 'booking'} : null;
    }
    if (f === 'dining') {
      // Typed in for now: Royal's booking data isn't known to hold it (to check
      // once the sailing's schedule is out; docs/ROYAL_LOGIN_DATA.md).
      return null;
    }
    var c = roomCabin();
    if (f === 'deck') {
      return c ? {value: 'Deck ' + c.deck, src: 'cabin'} : b.deck ? {value: b.deck, src: 'booking'} : null;
    }
    // Stairs: the nearest on the cabin's deck, while that's the deck chosen.
    var s = c && deckNo($('deck').value) === c.deck ? CL.stairs(MR.cabins, c) : [];
    return s.length ? {value: CL.stairName(MR.cabins, s[0]), src: 'map'} : null;
  }

  // The drop-down's choices: the ship's decks (1-18 without a table), and the
  // chosen deck's stairwells (the generic list without map data).
  function meNames(f) {
    if (f === 'dining') {
      return (MR.dining || []).length ? MR.dining : ['Main Dining Room'];
    }
    if (f === 'deck') {
      var decks = MR.decks.slice();
      for (var d = 1; !MR.decks.length && d <= 18; d++) {
        decks.push(d);
      }
      return decks.map(function(n) { return 'Deck ' + n; });
    }
    var names = MR.cabins ? CL.stairNames(MR.cabins, deckNo($('deck').value)) : [];
    return names.length ? names : MR.generic;
  }

  function meSet(f, v) {
    if (ME_LISTS.indexOf(f) === -1) {
      $(f).value = v;
      return;
    }
    // A value that isn't in the list (typed before the drop-downs) stays as an extra option.
    var names = meNames(f).slice();
    if (v && names.indexOf(v) === -1) {
      names.push(v);
    }
    $(f).innerHTML = '<option value="">Not set</option>' +
      names.map(function(n) { return '<option>' + esc(n) + '</option>'; }).join('');
    $(f).value = v;
  }

  // A field is a hand edit when it differs from what would fill it. An empty
  // stateroom never is: the booking's fills it again.
  function meIsEdit(f) {
    var v = $(f).value.trim();
    var a = meAuto(f);
    if (!v) {
      return f !== 'stateroom' && !!a;
    }
    return !(a && v === a.value);
  }

  // Refill the field unless it's a hand edit (or `keep`), then show its chip and
  // the "Your change is kept" line.
  function meShow(f, keep) {
    var a = meAuto(f);
    if (!meEdited[f] && !keep) {
      meSet(f, a ? a.value : '');
    } else if (ME_LISTS.indexOf(f) !== -1) {
      meSet(f, $(f).value);
    }
    var chip = $(f + 'Src');
    var kept = $(f + 'Kept');
    chip.hidden = !a || (!meEdited[f] && (!a.value || $(f).value.trim() !== a.value));
    kept.hidden = !a || !meEdited[f];
    if (f === 'stateroom') {
      $(f).placeholder = a && !a.value ? 'Not assigned yet' : '';
    }
    if (!a) {
      return;
    }
    var name = SRC_NAME[a.src];
    chip.textContent = meEdited[f] ? 'Edited' : 'From ' + name;
    chip.className = meEdited[f] ? 'fsrc edit' : 'fsrc';
    kept.innerHTML = '<span>Your change is kept. ' + esc(name.charAt(0).toUpperCase() + name.slice(1)) +
      ' says ' + (a.value ? esc(a.value) : 'no cabin assigned yet') + '.</span><button type="button" data-f="' + f +
      '">Use ' + esc(name) + '</button>';
  }

  function meShowAll(keepRoom) {
    ME_FIELDS.forEach(function(f) { meShow(f, keepRoom && f === 'stateroom'); });
    var help = 'Digits only.';
    if (MR.cabins && $('stateroom').value) {
      help += roomCabin() ? ' Found on ' + MR.shipName + ': deck and stairs filled in.' :
        ' Not on the ' + MR.shipName + ' deck plans. Check the number, or pick your deck.';
    }
    $('roomHelp').textContent = help;
  }

  ME_FIELDS.forEach(function(f) {
    var v = String(me[f] || '').trim();
    if (f === 'stateroom') {
      v = v.replace(/[^0-9]/g, '');
    } else if (f === 'deck' && deckNo(v)) {
      v = 'Deck ' + deckNo(v);
    }
    meSet(f, v);
    // Settings saved before 1.3.3 have no sources: a value that differs from
    // what would fill it counts as a hand edit.
    meEdited[f] = me.src ? me.src[f] === 'edited' : !!v && meIsEdit(f);
    meShow(f);
  });
  meShowAll();

  $('stateroom').addEventListener('input', function() {
    var el = $('stateroom');
    var digits = el.value.replace(/[^0-9]/g, '');
    if (digits !== el.value) {
      el.value = digits;
    }
    meEdited.stateroom = meIsEdit('stateroom');
    meShowAll(true);
  });
  $('stateroom').addEventListener('change', function() { meShowAll(); });
  ['deck', 'stairs', 'muster', 'dining'].forEach(function(f) {
    $(f).addEventListener(f === 'muster' ? 'input' : 'change', function() {
      meEdited[f] = meIsEdit(f);
      meShowAll(true);
    });
  });
  ME_FIELDS.forEach(function(f) {
    $(f + 'Kept').addEventListener('click', function(e) {
      if (e.target.getAttribute('data-f')) {
        meEdited[f] = false;
        meShowAll();
      }
    });
  });

  function segment(id, value) {
    var buttons = $(id).querySelectorAll('button');
    function set(v) {
      Array.prototype.forEach.call(buttons, function(b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === String(v)));
      });
    }
    Array.prototype.forEach.call(buttons, function(b) {
      b.addEventListener('click', function() { set(b.getAttribute('data-v')); });
    });
    set(value);
    return function() {
      var on = $(id).querySelector('button[aria-pressed=true]');
      return on ? on.getAttribute('data-v') : String(value);
    };
  }
  var getTheme = segment('theme', S.theme || 'light');
  var getLead = segment('lead', S.reminderLead || 15);
  var getReserveAt = segment('reserveAt', S.reserveAlertAt || 1200);
  var getUnits = segment('units', S.units || 'm');
  var getRestroomFor = segment('restroomFor', S.restroomFor || '');

  // ---- Me > Usage log (docs/PROJECT_BRIEF.md, "Usage log"). Copied in parts,
  // since the Pebble app's WebView can't save or share a file.
  var U = S.usage || {on: true, label: '', count: 0, chars: 0, dropped: 0, since: null, header: '', shown: 0, text: ''};
  var logParts = splitLog(U.header, U.text, S.logPartChars);
  var logClear = false;
  makeSwitch('logOn', U.on !== false);
  $('logLabel').value = U.label || '';
  $('logCount').textContent = String(U.count);
  $('logSize').textContent = kb(U.chars);
  $('logCap').textContent = 'of ' + kb(S.logCapChars);
  $('logSince').textContent = U.since ?
    new Date(U.since).toLocaleDateString(undefined, {day: 'numeric', month: 'short'}) : '-';
  var trimNotes = [];
  if (U.shown < U.count) {
    trimNotes.push('This page holds the newest ' + U.shown + ' of ' + U.count + ' entries (it has a size limit), ' +
                   'so the copy starts there. Nothing is deleted.');
  }
  if (U.dropped) {
    trimNotes.push(U.dropped + ' oldest entries were dropped when the log was full.');
  }
  $('logTrim').textContent = trimNotes.join(' ');
  $('logTrim').hidden = !trimNotes.length;
  $('logParts').innerHTML = logParts.length ? logParts.map(function(p, i) {
    return '<button class="pill tonal wide" data-part="' + i + '">' +
      (logParts.length > 1 ? 'Copy part ' + (i + 1) + ' of ' + logParts.length : 'Copy log') + '</button>';
  }).join('') : '<p class="muted" style="margin-top:12px">Nothing logged yet.</p>';
  function copyText(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
  Array.prototype.forEach.call($('logParts').querySelectorAll('[data-part]'), function(b) {
    b.addEventListener('click', function() {
      var i = +b.getAttribute('data-part');
      var ok = copyText(logParts[i]);
      var what = logParts.length > 1 ? 'Part ' + (i + 1) + ' of ' + logParts.length : 'The log';
      $('logCopied').className = ok ? 'help ok' : 'help error';
      $('logCopied').textContent = ok ? what + ' copied (' + kb(logParts[i].length) + '). Paste it' +
        (i + 1 < logParts.length ? ', then copy the next part.' : '.') : 'Copying didn\'t work. Try again.';
    });
  });
  $('logClear').addEventListener('click', function() {
    logClear = !logClear;
    $('logClear').textContent = logClear ? 'Keep log' : 'Clear log';
    $('logClearNote').textContent = 'The log (' + U.count + ' entries) is cleared when you tap Save. ' +
      'Copy it first if you need it.';
    $('logClearNote').hidden = !logClear;
  });

  // ---- Me > Map check (docs/PROJECT_BRIEF.md, "Map check"): on a ship with a
  // map, answers to its open source conflicts, the watch's flags and the map
  // problems the app found, each with an optional where and note.
  var MC = S.mapCheck;
  var mcNotes = {};    // id -> note, edited in place
  var mcTouched = {};  // id -> true when changed here, null when removed
  var mcAdded = [];    // Add a problem: {type, place, deck, pos, side, note}, null once removed
  var mcClear = false;
  var MC_ANSWERS = [['website right', 'Website right'], ['app right', 'App right'], ['neither', 'Neither'],
                    ['not checked', 'Not checked']];
  function mcNote(id) {
    if (id.indexOf('new:') === 0) {
      return mcAdded[+id.slice(4)];
    }
    if (!mcNotes[id]) {
      mcNotes[id] = {id: id, type: 'answer', conflict: id.slice(2)};
    }
    return mcNotes[id];
  }
  function mcHasDetails(n) {
    return !!(n.note || n.deck || n.pos || n.side || (n.answer && n.answer !== 'not checked'));
  }
  function mcWhen(ms) {
    var d = new Date(ms);
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ', ' +
      d.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
  }
  // A ship with no Royal app plan to compare (Explorer) is asked "Is the map right?"
  // with the same stored answers: 'website right' = map right, 'neither' = map wrong.
  var MC_ANSWERS_MAP = [['website right', 'Map right'], ['neither', 'Map wrong'], ['not checked', 'Not checked']];
  function mcAnswersFor(conflictId) {
    var c = MC.conflicts.filter(function(x) { return x.id === conflictId; })[0];
    return c && !c.app ? MC_ANSWERS_MAP : MC_ANSWERS;
  }
  function mcChip(n) {
    if (n.type === 'answer') {
      var a = mcAnswersFor(n.conflict || String(n.id || '').slice(2)).filter(function(x) { return x[0] === n.answer; })[0] ||
        MC_ANSWERS.filter(function(x) { return x[0] === n.answer; })[0];
      return n.answer && n.answer !== 'not checked' ? '<span class="schip done">' + a[1] + '</span>' :
        mcHasDetails(n) ? '<span class="schip done">Noted</span>' : '<span class="schip need">Not checked</span>';
    }
    if (n.type === 'added') {
      return '<span class="schip done">Added</span>';
    }
    return mcHasDetails(n) ? '<span class="schip done">Details added</span>' :
      '<span class="schip need">Add details</span>';
  }
  function mcSeg(field, value, options, cls) {
    return '<div class="seg ' + cls + '">' + options.map(function(o) {
      return '<button data-f="' + field + '" data-v="' + o[0] + '" aria-pressed="' + (value === o[0]) + '">' +
        o[1] + '</button>';
    }).join('') + '</div>';
  }
  function mcEditor(n) {
    return '<label>Where (optional)</label><div class="mcw"><select data-f="deck" aria-label="Deck">' +
      '<option value="">Deck</option>' + MC.decks.map(function(d) {
        return '<option value="' + d + '"' + (+n.deck === d ? ' selected' : '') + '>Deck ' + d + '</option>';
      }).join('') + '</select>' +
      mcSeg('pos', n.pos, [['fore', 'Fore'], ['mid', 'Mid'], ['aft', 'Aft']], 'small') +
      mcSeg('side', n.side, [['port', 'Port'], ['stbd', 'Stbd']], 'small') + '</div>' +
      '<label>Note</label><input data-f="note" maxlength="200" value="' + esc(n.note || '') + '" ' +
      'placeholder="What you found">';
  }
  function mcItem(id, n, title, sub, body, removable) {
    return '<details class="mc" data-id="' + id + '"' + (id.indexOf('new:') === 0 ? ' open' : '') + '><summary>' +
      '<span class="t"><b>' + title + '</b><span class="muted">' + sub + '</span></span>' +
      '<span data-chip>' + mcChip(n) + '</span></summary>' + body + mcEditor(n) +
      (removable ? '<div class="actions"><button class="textbtn" data-act="remove">Remove</button></div>' : '') +
      '</details>';
  }
  function mcRender() {
    var html = [];
    var notes = Object.keys(mcNotes).map(function(id) { return mcNotes[id]; })
      .sort(function(a, b) { return (a.ms || 0) - (b.ms || 0); });
    html.push('<h3 class="mch">To check on board</h3>');
    MC.conflicts.forEach(function(c) {
      var id = 'c:' + c.id;
      var n = mcNotes[id] || {id: id, type: 'answer'};
      var about = c.venues ? c.venues.join(', ') : c.deck ? 'Deck ' + c.deck + (c.kind === 'restroom' ? ' restrooms' : '') : 'Whole ship';
      html.push(mcItem(id, n, esc(c.check), esc(about),
        (c.how ? '<p class="src"><b>How to check:</b> ' + esc(c.how) + '</p>' : '') +
        '<p class="src"><b>Website plans:</b> ' + esc(c.svg) + '</p>' +
        (c.app ? '<p class="src"><b>Royal app:</b> ' + esc(c.app) + '</p>' : '') +
        (c.web ? '<p class="src"><b>Other web pages:</b> ' + esc(c.web) + '</p>' : '') +
        (c.schedule ? '<p class="src"><b>Royal&#39;s schedule:</b> ' + esc(c.schedule) + '</p>' : '') +
        '<p class="src"><b>The map uses:</b> ' +
        esc(c.using === 'svg' ? 'the website plans' : c.using === 'app' ? 'the Royal app' : c.using) + '</p>' +
        '<label>' + (c.app ? 'Which is right?' : 'Is the map right?') + '</label>' +
        mcSeg('answer', n.answer || 'not checked', mcAnswersFor(c.id), 'ans'), false));
    });
    var groups = [['flag', 'Flagged on the watch'], ['found', 'Found by the app'], ['added', 'Problems you added']];
    groups.forEach(function(g) {
      var list = notes.filter(function(n) { return n.type === g[0]; });
      if (g[0] === 'added') {
        list = list.concat(mcAdded.map(function(n, i) { return n ? {n: n, id: 'new:' + i} : null; })
          .filter(Boolean));
      }
      if (!list.length) {
        return;
      }
      html.push('<h3 class="mch">' + g[1] + '</h3>');
      list.forEach(function(x) {
        var n = x.n || x;
        var id = x.n ? x.id : n.id;
        if (g[0] === 'flag') {
          html.push(mcItem(id, n, esc(n.place) + (mcHasDetails(n) ? '' : ' &ndash; add details'),
            'Flagged on watch ' + esc(mcWhen(n.ms)),
            (n.shown ? '<p class="src"><b>The page showed:</b> ' + esc(n.shown) + '</p>' : '') +
            '<p class="src"><b>Route start:</b> ' + esc(n.start || 'unknown') + '</p>' +
            (n.approx ? '<p class="src">The spot was marked approximate.</p>' : '') +
            (n.demo ? '<p class="src">Flagged while the watch showed the demo.</p>' : ''), true));
        } else if (g[0] === 'found') {
          html.push(mcItem(id, n, esc(n.place), esc(n.problem),
            '<p class="src">Found ' + (n.count > 1 ? n.count + ' times, first ' + esc(mcWhen(n.ms)) + ', last ' +
              esc(mcWhen(n.last)) : esc(mcWhen(n.ms))) + '.</p>', true));
        } else {
          html.push(mcItem(id, n, esc(n.place || 'New problem'), n.ms ? 'Added ' + esc(mcWhen(n.ms)) : 'Not saved yet',
            '<label>Place</label><input data-f="place" maxlength="60" value="' + esc(n.place || '') + '" ' +
            'placeholder="Venue, restroom, stairs...">', true));
        }
      });
    });
    $('mapList').innerHTML = html.join('');
    mcStats();
  }
  function mcStats() {
    var answered = MC.conflicts.filter(function(c) {
      var n = mcNotes['c:' + c.id];
      return n && n.answer && n.answer !== 'not checked';
    }).length;
    var count = function(type) {
      return Object.keys(mcNotes).filter(function(id) { return mcNotes[id].type === type; }).length;
    };
    $('mapChecked').textContent = String(answered);
    $('mapOf').textContent = 'of ' + MC.conflicts.length + ' checked';
    $('mapFlags').textContent = String(count('flag'));
    $('mapFound').textContent = String(count('found'));
  }
  function mcChanged(box, n) {
    var id = box.getAttribute('data-id');
    if (id.indexOf('new:') !== 0) {
      mcTouched[id] = true;
    }
    box.querySelector('[data-chip]').innerHTML = mcChip(n);
    if (n.type === 'added') {
      box.querySelector('summary b').textContent = n.place || 'New problem';
    } else if (n.type === 'flag') {
      box.querySelector('summary b').innerHTML = esc(n.place) + (mcHasDetails(n) ? '' : ' &ndash; add details');
    }
    mcStats();
  }
  if (MC) {
    $('mapCard').hidden = false;
    (MC.notes || []).forEach(function(n) { mcNotes[n.id] = n; });
    $('mapIntro').textContent = 'The ' + MC.name + ' map was built from two sources that disagree in places. ' +
      'On board, check each question below and note what\'s right. Flag a map problem on a watch place page, ' +
      'or add one here, for anything else that\'s wrong.';
    mcRender();
    $('mapList').addEventListener('click', function(e) {
      var b = e.target.closest('button');
      var box = e.target.closest('.mc');
      if (!b || !box) {
        return;
      }
      var id = box.getAttribute('data-id');
      var n = mcNote(id);
      if (b.getAttribute('data-act') === 'remove') {
        if (id.indexOf('new:') === 0) {
          mcAdded[+id.slice(4)] = null;
        } else {
          mcTouched[id] = null;
          delete mcNotes[id];
        }
        mcRender();
        return;
      }
      var f = b.getAttribute('data-f');
      var v = b.getAttribute('data-v');
      // Where buttons turn off when tapped again; an answer is always one of four.
      n[f] = f !== 'answer' && n[f] === v ? undefined : v;
      Array.prototype.forEach.call(b.parentNode.querySelectorAll('button'), function(o) {
        o.setAttribute('aria-pressed', String(o.getAttribute('data-v') === n[f]));
      });
      mcChanged(box, n);
    });
    var onField = function(e) {
      var el = e.target;
      var box = el.closest('.mc');
      var f = el.getAttribute('data-f');
      if (!box || !f || el.tagName === 'BUTTON') {
        return;
      }
      var n = mcNote(box.getAttribute('data-id'));
      n[f] = el.value.trim() ? (f === 'deck' ? +el.value : el.value.trim()) : undefined;
      mcChanged(box, n);
    };
    $('mapList').addEventListener('input', onField);
    $('mapList').addEventListener('change', onField);
    $('mapAdd').addEventListener('click', function() {
      mcAdded.push({type: 'added'});
      mcRender();
      var inputs = $('mapList').querySelectorAll('[data-id="new:' + (mcAdded.length - 1) + '"] input');
      if (inputs.length) {
        inputs[0].focus();
      }
    });
    $('mapCopy').addEventListener('click', function() {
      var notes = Object.keys(mcNotes).map(function(id) { return mcNotes[id]; })
        .concat(mcAdded.filter(Boolean)).sort(function(a, b) { return (a.ms || 0) - (b.ms || 0); });
      var text = mapExport(MC, notes, $('logLabel').value.trim(), new Date());
      var ok = copyText(text);
      $('mapCopied').className = ok ? 'help ok' : 'help error';
      $('mapCopied').textContent = ok ? 'Notes copied (' + kb(text.length) + '). Paste them into a note or an email.' :
        'Copying didn\'t work. Try again.';
    });
    $('mapClear').addEventListener('click', function() {
      mcClear = !mcClear;
      $('mapClear').textContent = mcClear ? 'Keep notes' : 'Clear notes';
      $('mapClearNote').textContent = 'Every map note and answer is deleted when you tap Save. Copy them first ' +
        'if you need them.';
      $('mapClearNote').hidden = !mcClear;
    });
  }
  function mapResult() {
    var FIELDS = ['answer', 'deck', 'pos', 'side', 'note', 'place'];
    var pick = function(n) {
      var f = {};
      FIELDS.forEach(function(k) {
        if (n[k] !== undefined) {
          f[k] = n[k];
        }
      });
      return f;
    };
    var notes = {};
    Object.keys(mcTouched).forEach(function(id) {
      notes[id] = mcTouched[id] === null ? null : pick(mcNotes[id]);
    });
    return {ship: MC.ship, clear: mcClear, notes: notes, added: mcAdded.filter(Boolean).map(pick)};
  }

  // ---- Cruise > Share my plan (docs/DESIGN.md §12.2). The Pebble app's
  // WebView can't open Android's share sheet (probe, 2026-09-26), so Share plan
  // copies the text and Import plan takes it pasted. Import changes this page's
  // state like any other edit and saves it with Apply or Accept all.
  var imported = null;   // counts for the usage log, once a plan is applied
  var planItems = [];    // share.js diff() items of the pasted plan
  var planChoices = [];  // 'theirs' or 'mine' per item, for Review each

  function myPlan() {
    var stars = {};
    Object.keys(savedStars).concat(Object.keys(starChanges)).forEach(function(k) {
      if (isStarred(k)) {
        stars[k] = true;
      }
    });
    var cabin = {};
    ME_FIELDS.forEach(function(f) { cabin[f] = $(f).value.trim(); });
    return {ship: S.cruise.shipCode, sailDate: S.cruise.sailDate, stars: stars, personal: personal, days: days,
            venues: VS ? vOver : {}, cabin: cabin};
  }

  function plural(n, one, many) {
    return '<b>' + n + '</b> ' + (n === 1 ? one : many);
  }

  function renderShare() {
    $('shareCard').hidden = !S.cruise;
    if (!S.cruise) {
      return;
    }
    var c = SH.counts(SH.build(myPlan(), false));
    $('shareCounts').innerHTML = '<div>' + plural(c.stars, 'starred event', 'starred events') + '</div>' +
      '<div>' + plural(c.personal, 'personal entry', 'personal entries') + '</div>' +
      '<div>' + plural(c.daySettings, 'day with all-aboard or ship-time changes',
                       'days with all-aboard or ship-time changes') + '</div>' +
      '<div>' + plural(c.itinerary, 'itinerary edit', 'itinerary edits') + ' &middot; ' +
      plural(c.venues, 'venue fix', 'venue fixes') + '</div>';
  }

  function sailText(iso) {
    var d = dateObj(iso);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  $('shareCopy').addEventListener('click', function() {
    var ship = S.cruise.shipName.replace(/ of the Seas$/i, '');
    var text = SH.encode(SH.build(myPlan(), $('shareCabin').checked), ship + ' · sails ' + sailText(S.cruise.sailDate));
    var ok = copyText(text);
    if (ok) {
      backupAt = Date.now();
      backupChanged = true;
      renderStatus();
    }
    $('shareCopied').className = ok ? 'help ok' : 'help error';
    $('shareCopied').textContent = ok ? 'Plan copied (' + kb(text.length) + '). Paste it into a message to your ' +
      'travel companion, or keep it in a note as a backup.' : 'Copying didn\'t work. Try again.';
  });

  $('shareImport').addEventListener('click', function() {
    show('plan', 'Import plan');
    $('planPaste').value = '';
    readPlan();
  });

  function dayOf(date) {
    for (var i = 0; i < itinerary.length; i++) {
      if (itinerary[i].date === date) {
        return {n: i + 1, port: itinerary[i].port || ''};
      }
    }
    return null;
  }

  function dayText(date, withPort) {
    var d = dayOf(date);
    return d ? 'Day ' + d.n + (withPort && d.port ? ' · ' + d.port : '') : dayLabel(date);
  }

  function minutesText(m) {
    return m + ' min';
  }

  var DAY_NAMES = {allAboard: 'All aboard', shift: 'All-aboard shift', buffer: 'All aboard before departure',
                   warn: 'Warning period', offset: 'Local time', edit: 'Itinerary'};
  var CABIN_NAMES = {stateroom: 'Stateroom', deck: 'Deck', stairs: 'Nearest stairs', muster: 'Muster station',
                     dining: 'Main dining room'};

  function dayValue(f, v) {
    if (v === null || v === undefined) {
      return 'not set';
    }
    if (f === 'allAboard') {
      return shortClock(v);
    }
    if (f === 'shift') {
      return (v > 0 ? '+' : '') + minutesText(v);
    }
    if (f === 'buffer' || f === 'warn') {
      return minutesText(v);
    }
    if (f === 'offset') {
      return offsetText(v).replace('&minus;', '-');
    }
    var parts = [];
    if (v.type) {
      parts.push(TYPE_NAMES[v.type] || v.type);
    }
    if (v.port) {
      parts.push(v.port);
    }
    if (v.arrive || v.depart) {
      parts.push((v.arrive ? shortClock(v.arrive) : '-') + ' to ' + (v.depart ? shortClock(v.depart) : '-'));
    }
    return parts.join(', ') || 'Royal\'s';
  }

  function venueValue(o) {
    if (!o) {
      return 'built-in';
    }
    var parts = [];
    if (o.decks && o.decks.length) {
      parts.push('Deck ' + o.decks.join(', '));
    }
    if (o.position) {
      parts.push(o.position);
    }
    if (o.neighborhood) {
      parts.push(o.neighborhood);
    }
    return parts.join(', ') || (o.confirmed ? 'checked' : 'built-in');
  }

  // Each row: {title, sub, options: [[choice, label], [choice, label]]}.
  function planRow(it) {
    if (it.group === 'stars') {
      var e = it.event.split('|');
      var what = it.reserved ? (it.theirsOnly ? 'They marked it reserved' : 'Only you marked it reserved') :
        (it.theirsOnly ? 'They starred it' : 'Only you starred it');
      return {title: e[0], sub: dayText(e[1]) + ' · ' + shortClock(e[2]) + ' · ' + what,
              options: it.theirsOnly ? [['theirs', it.reserved ? 'Add mark' : 'Add star'], ['mine', 'Skip']] :
                [['mine', 'Keep mine'], ['theirs', it.reserved ? 'Unmark' : 'Unstar']]};
    }
    if (it.group === 'personal') {
      var p = it.entry;
      return {title: p.title, sub: dayText(p.date) + ' · ' + shortClock(p.time) + (p.venue ? ' · ' + p.venue : '') +
              ' · Their entry', options: [['theirs', 'Add'], ['mine', 'Skip']]};
    }
    var theirs;
    var yours;
    var title;
    if (it.group === 'days') {
      title = DAY_NAMES[it.field] + ', ' + dayText(it.date, true);
      theirs = dayValue(it.field, it.theirs);
      yours = dayValue(it.field, it.mine);
    } else if (it.group === 'venues') {
      title = it.name;
      theirs = venueValue(it.theirs);
      yours = venueValue(it.mine);
    } else {
      title = CABIN_NAMES[it.field];
      theirs = it.theirs;
      yours = it.mine || 'not set';
    }
    return {title: title, sub: 'Theirs ' + theirs + ' · yours ' + yours,
            options: [['theirs', 'Use theirs'], ['mine', 'Keep mine']]};
  }

  var GROUP_NAMES = {stars: 'STARS', personal: 'PERSONAL ENTRIES', days: 'DAY SETTINGS', venues: 'VENUE FIXES',
                     cabin: 'CABIN DETAILS'};

  function shipText(code) {
    var found = (S.ships || []).filter(function(sh) { return sh.code === code; })[0];
    return found ? found.name : code;
  }

  // Reads the pasted message and shows the summary (or what's wrong with it).
  function readPlan() {
    planItems = [];
    $('planSum').innerHTML = '';
    $('planList').innerHTML = '';
    document.body.classList.remove('importing');
    var text = $('planPaste').value;
    $('planHelp').className = 'help';
    $('planHelp').textContent = '';
    if (!text.trim()) {
      return;
    }
    var r = SH.decode(text);
    if (r.error) {
      $('planHelp').className = 'help error';
      $('planHelp').textContent = r.error;
      return;
    }
    var plan = r.plan;
    if (plan.ship !== S.cruise.shipCode || plan.sail !== S.cruise.sailDate) {
      $('planHelp').className = 'help error';
      $('planHelp').textContent = 'This plan is for ' + shipText(plan.ship) + ' sailing ' + sailText(plan.sail) +
        '. Yours is ' + S.cruise.shipName + ' sailing ' + sailText(S.cruise.sailDate) +
        '. A plan only imports onto the same sailing.';
      return;
    }
    planItems = SH.diff(SH.build(myPlan(), true), plan);
    planChoices = planItems.map(function(it) { return it.def; });
    if (!planItems.length) {
      $('planSum').innerHTML = '<div class="card hero"><h2>Nothing to import</h2><p>Your plan already has ' +
        'everything in theirs.</p></div>';
      return;
    }
    $('planSum').innerHTML = '<div class="card"><h2>' + planItems.length + (planItems.length === 1 ?
      ' difference' : ' differences') + '</h2><p class="muted">Same ship and sail date</p>' +
      '<div class="actions"><button class="pill filled" id="planAll">Accept all</button>' +
      '<button class="pill tonal" id="planEach">Review each</button>' +
      '<button class="textbtn" id="planReject">Reject import</button></div>' +
      '<p class="help">Accept all adds their stars and uses their settings where they differ. It never ' +
      'unstars or deletes anything of yours.</p></div>';
    $('planAll').addEventListener('click', function() {
      applyPlan(planItems.map(function(it) { return it.def; }));
    });
    $('planEach').addEventListener('click', function() {
      renderPlanList();
      document.body.classList.add('importing');
      $('planList').scrollIntoView({block: 'start'});
    });
    $('planReject').addEventListener('click', function() {
      $('planPaste').value = '';
      goTo('cruise');
    });
  }

  function renderPlanList() {
    var html = '';
    var group = null;
    planItems.forEach(function(it, i) {
      if (it.group !== group) {
        html += (group ? '</div>' : '') + '<div class="card igroup"><div class="shead">' + GROUP_NAMES[it.group] +
          '</div>';
        group = it.group;
      }
      var row = planRow(it);
      html += '<div class="irow"><b>' + esc(row.title) + '</b><span>' + esc(row.sub) + '</span>' +
        '<div class="seg small">' + row.options.map(function(o) {
          return '<button data-i="' + i + '" data-c="' + o[0] + '" aria-pressed="' + (planChoices[i] === o[0]) + '">' +
            esc(o[1]) + '</button>';
        }).join('') + '</div></div>';
    });
    $('planList').innerHTML = html + (group ? '</div>' : '');
  }

  $('planPaste').addEventListener('input', readPlan);
  $('planList').addEventListener('click', function(ev) {
    var b = ev.target.closest('[data-i]');
    if (b) {
      planChoices[+b.getAttribute('data-i')] = b.getAttribute('data-c');
      renderPlanList();
    }
  });
  $('planCancel').addEventListener('click', function() {
    $('planList').innerHTML = '';
    document.body.classList.remove('importing');
    window.scrollTo(0, 0);
  });
  $('planApply').addEventListener('click', function() {
    applyPlan(planChoices);
  });

  // Makes the chosen changes on this page, then saves it.
  function applyPlan(choices) {
    var ch = SH.changes(planItems, choices);
    var n = {stars: 0, unstarred: 0, personal: ch.personal.length, days: 0, venues: 0, cabin: 0};
    Object.keys(ch.stars).forEach(function(k) {
      setMark(k, ch.stars[k]);
      n[ch.stars[k] ? 'stars' : 'unstarred']++;
    });
    ch.personal.forEach(function(p) {
      personal.push({title: String(p.title).slice(0, 63), venue: String(p.venue || '').slice(0, 31), date: p.date,
                     time: p.time || null, minutes: p.minutes || 0});
    });
    Object.keys(ch.days).forEach(function(date) {
      if (days[date]) {
        Object.keys(ch.days[date]).forEach(function(f) {
          days[date][f] = ch.days[date][f];
          n.days++;
        });
      }
    });
    if (VS) {
      Object.keys(ch.venues).forEach(function(name) {
        vOver[name] = ch.venues[name];
        vChanged = true;
        n.venues++;
      });
    }
    SH.CABIN_FIELDS.forEach(function(f) {
      if (ch.cabin.hasOwnProperty(f)) {
        meSet(f, ch.cabin[f]);
        meEdited[f] = meIsEdit(f);
        n.cabin++;
      }
    });
    n.of = planItems.length;
    imported = n;
    close('save');
  }

  // ---- Save / Download
  function result(action) {
    var r = {
      action: action,
      theme: getTheme(),
      reminderLead: parseInt(getLead(), 10),
      reserveAlertAt: parseInt(getReserveAt(), 10),
      units: getUnits(),
      restroomFor: getRestroomFor(),
      me: {}
    };
    r.me.src = {};
    ME_FIELDS.forEach(function(f) {
      r.me[f] = $(f).value.trim();
      var a = meAuto(f);
      if (meEdited[f] || a) {
        r.me.src[f] = meEdited[f] ? 'edited' : a.src;
      }
    });
    r.me.clockNote = $('clockNote').value.trim();
    if (fetchedShips) {
      r.ships = fetchedShips;
    }
    r.showFeatured = featuredOn();
    r.alwaysHints = hintsOn();
    r.androidServes = switchOn('androidServes');
    if (switchOn('testAlerts') !== (S.testAlerts === true)) {
      r.testAlerts = switchOn('testAlerts');  // only when flipped, so an hour ending here doesn't restart it
    }
    if (backupChanged) {
      r.backupAt = backupAt;
    }
    r.usage = {on: switchOn('logOn'), label: $('logLabel').value.trim(), clear: logClear};
    if (MC) {
      r.mapCheck = mapResult();
    }
    if (SD) {
      r.shipSides = {ship: SD.ship, all: switchOn('flipAll'), decks: flipDecks.slice(), confirmed: switchOn('sidesOk')};
    }
    r.hiddenCats = hidden.slice();
    r.ageFilters = ageOn.slice();
    if (Object.keys(starChanges).length) {
      r.stars = starChanges;
      r.starTimes = starTimes;
    }
    if (evDates.length) {
      r.personal = personal;
    }
    if (imported) {
      r.imported = imported;
    }
    if (voiceTry) {
      r.voiceTest = voiceTry;
    }
    if (placesChanged) {
      r.places = myPlaces;
    }
    if (VS && vChanged) {
      r.venues = {ship: VS.ship, overrides: vOver};
    }
    if (itinerary.length) {
      r.days = {};
      itinerary.forEach(function(d) {
        var set = JSON.parse(JSON.stringify(days[d.date]));
        if (!set.allAboard) {
          delete set.allAboard;
        }
        r.days[d.date] = Object.keys(set).length ? set : null;
      });
    }
    if (action === 'download' || action === 'download-login') {
      var code = $('ship').value;
      var opt = $('ship').options[$('ship').selectedIndex];
      r.download = {ship: {code: code, name: opt ? opt.textContent : code}, sailDate: chosenDate()};
      if (action === 'download-login') {
        r.login = {email: $('rcEmail').value.trim(), password: $('rcPassword').value};
      }
    } else if (pastedBundle) {
      r.bundle = pastedBundle;
    }
    return r;
  }

  function close(action) {
    if (editing !== null) {
      if (!$('events').classList.contains('active')) {
        document.querySelector('nav [data-screen=events]').click();
      }
      $('peErr').textContent = 'Tap ' + (editing >= 0 ? 'Update' : 'Add') + ' or Cancel for this entry first.';
      $('peErr').scrollIntoView({block: 'center'});
      return;
    }
    if (action === 'save' && $('paste').value.trim() && !pastedBundle) {
      $('backup').open = true;
      $('pasteHelp').scrollIntoView({block: 'center'});
      return;
    }
    var text = JSON.stringify(result(action));
    $('rcPassword').value = '';
    document.location = returnUrl() + encodeURIComponent(text);
  }
  $('save').addEventListener('click', function() { close('save'); });
  var voiceTry = '';
  var myPlaces = JSON.parse(JSON.stringify(S.places || []));
  var placesChanged = false;
  function renderPlaces() {
    var list = $('placesList');
    list.innerHTML = '';
    myPlaces.forEach(function(e, i) {
      var row = document.createElement('div');
      row.className = 'chg';
      var name = document.createElement('input');
      name.maxLength = 40;
      name.placeholder = 'Name, e.g. Mom\'s cabin';
      name.value = e.name || '';
      var to = document.createElement('input');
      to.maxLength = 40;
      to.placeholder = 'Cabin number or venue';
      to.value = e.cabin || e.place || '';
      var del = document.createElement('button');
      del.className = 'textbtn';
      del.textContent = 'Remove';
      function sync() {
        var v = to.value.trim();
        myPlaces[i] = /^\d{3,5}$/.test(v) ? {name: name.value, cabin: v} : {name: name.value, place: v};
        placesChanged = true;
      }
      name.addEventListener('input', sync);
      to.addEventListener('input', sync);
      del.addEventListener('click', function() {
        myPlaces.splice(i, 1);
        placesChanged = true;
        renderPlaces();
      });
      row.appendChild(name);
      row.appendChild(to);
      row.appendChild(del);
      list.appendChild(row);
    });
  }
  $('placeAdd').addEventListener('click', function() {
    if (myPlaces.length < 20) {
      myPlaces.push({name: '', place: ''});
      placesChanged = true;
      renderPlaces();
    }
  });
  renderPlaces();
  $('voiceTryGo').addEventListener('click', function() {
    voiceTry = $('voiceTry').value.trim();
    if (voiceTry) {
      close('save');
    }
  });
  $('download').addEventListener('click', function() { close('download'); });
  $('downloadLogin').addEventListener('click', function() { close('download-login'); });
  if (S.watchStorage) {
    $('watchStorage').textContent = 'Watch storage: the saved schedule uses ' + kb(S.watchStorage.bytes) +
      ' of ' + kb(S.watchStorage.max) + '.';
  }
  function kb(bytes) {
    return bytes < 10240 ? (Math.round(bytes / 102.4) / 10) + ' kB' : Math.round(bytes / 1024) + ' kB';
  }

  renderStatus();
  renderVenueCard();
  renderShare();
  renderDays();
  renderCats();
  renderAges();
  renderEvents();
  fillShips();
  loadSailings();
  if (S.shipsStale) {
    refreshShips();
  }
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

// state: {ships, cruise, status, itinerary, days, categories, hiddenCats, ageFilters, showFeatured, schedule, stars,
//         personal, venues, me, theme, reminderLead, reserveAlertAt, units, restroomFor, alwaysHints, androidServes,
//         shipSides ({ship, name, decks, all, flipDecks, confirmed} or null), gpsShips (names), api, appKey}
function buildPage(state, now) {
  now = now || new Date();
  // List sailings from two weeks ago on, so a sailing in progress still shows.
  var oldest = new Date(now.getTime() - 14 * 24 * 3600 * 1000);
  state.oldestSailDate = oldest.getFullYear() + '-' + pad2(oldest.getMonth() + 1) + '-' + pad2(oldest.getDate());
  state.pageNow = now.getTime();
  state.logCapChars = log.CAP_CHARS;
  state.logPartChars = log.PART_CHARS;
  // Escape '<' and the JS line separators U+2028/U+2029 so the state can't end the
  // script tag or break the script.
  var json = JSON.stringify(state).replace(/</g, '\\u003c')
    .replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028')
    .replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>Royal Pebble</title><style>' + CSS + '</style></head><body>' + BODY +
    '<script>' + findClashes.toString() + ';' + findGaps.toString() + ';' + readyMore.toString() + ';' + splitLog.toString() + ';' + mapExport.toString() + ';' +
    slice.isCasino.toString() + ';' + slice.eventCat.toString() + ';' + slice.ageText.toString() + ';' +
    slice.isFamily.toString() + ';' + slice.ageMask.toString() + ';(' +
    pageMain.toString() + ')(' + json + ', (' + venues.venueLib.toString() + ')(), (' +
    cabins.cabinLib.toString() + ')(), (' + share.shareLib.toString() + ')());</script>' +
    '</body></html>';
}

// For the Me tab (docs/DESIGN.md §12.6): the ship's cabin table (null
// without one), its decks for the drop-down ([] = 1-18), the generic stairs
// list, the booking's stateroom, deck and muster, and the ship's main dining
// rooms for the Dining drop-down ([] = a plain "Main Dining Room"). mapDecks:
// shipmap.decks().
function meRef(bundle, mapDecks) {
  var code = (bundle && bundle.ship && bundle.ship.code) || null;
  var mine = (bundle && bundle.mine) || {};
  var table = code ? cabins.table(code) : null;
  var decks = {};
  function add(d) {
    if (d >= 1 && d <= 20) {
      decks[d] = true;
    }
  }
  (mapDecks || []).forEach(add);
  if (table) {
    Object.keys(table.decks).forEach(function(d) { add(+d); });
  }
  if (code) {
    var vt = venues.builtIn(code).venues;
    Object.keys(vt).forEach(function(k) { vt[k].decks.forEach(add); });
  }
  var room = String(mine.stateroom || '').replace(/\D/g, '');
  var deck = venues.cabinDeck(mine.deck);
  var dining = code ? Object.keys(venues.builtIn(code).venues).filter(function(n) {
    return /^Main Dining Room/.test(n);
  }).sort() : [];
  return {
    ship: code,
    shipName: (bundle && bundle.ship && bundle.ship.name) || 'your ship',
    cabins: table,
    decks: Object.keys(decks).map(Number).sort(function(a, b) { return a - b; }),
    generic: cabins.GENERIC_STAIRS,
    dining: dining,
    // found: a login download found the booking, so an empty stateroom means
    // none assigned yet (a guarantee), not unknown.
    booking: {stateroom: room, deck: deck ? 'Deck ' + deck : '', muster: String(mine.muster || '').trim(),
              found: !!(bundle && bundle.mine)}
  };
}

function pageUrl(state, now) {
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(buildPage(state, now));
}

module.exports = {buildPage: buildPage, pageUrl: pageUrl, meRef: meRef, findClashes: findClashes, splitLog: splitLog,
                  mapExport: mapExport, findGaps: findGaps, readyMore: readyMore};
