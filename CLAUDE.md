# Oxford House Chapter Map

A free, static map (GitHub Pages) showing which Oxford House **chapter** each house belongs to,
built for the owner's Oxford House community. Live at **https://oxfordchapters.com/** (custom domain,
registered at Porkbun; since 2026-12-21 its nameservers are Cloudflare's (free plan), which proxies to GitHub Pages). Old address cterry001.github.io/oxford-dfw redirects there.
Repo `CTerry001/oxford-dfw`, branch `main`, root; the `CNAME` file holds the domain, so don't delete it.
Pushing to `main` redeploys in ~1 minute.

No build step: `index.html` + `js/app.js` + `js/views.js` + `js/geo.js` + `css/style.css`, data in `data/`.
Test locally with `python3 -m http.server` (opening the file directly won't load the data).
**After changing any CSS or JS file, bump the `?v=YYYYMMDD` tag (add a letter for a second change the same day)** on its `<link>`/`<script>` in every HTML page
(`grep -rn '?v=' --include=*.html .`). Browsers keep old copies for 10 minutes; without a new tag a visitor
can get the new page with old files and see a broken, unstyled page (happened 2026-12-07).

## The owner's standing decisions — follow these

**Start window and views** (owner's request, 2026-12-07)
- The plain address (oxfordchapters.com) opens a start window: pick an area (non-hidden regions from
  `regions.json`, labelled with `menuName`), then what to see: **All vacancies**, **Parole spot
  availability only**, or **All houses** (the chapter map). The map then shows only matching houses.
  The choice goes into the link (`?region=<id>&view=<id>`), so shared links and reloads skip the window.
  A link with `?region=` but no `view` (e.g. handout QR codes) opens the chapter map directly.
- The choices are a list in `js/views.js`. **To add a choice, add an entry there** (label, which houses
  match, the line shown per house, the summary). It's greyed out in areas without the data.
  Parole counts as tracked where the region has `parolePage`.
- **To add an area**: a `regions.json` entry with `menuName`, `vacanciesCsv` and `contactPhonesCsv`
  (`data/<area>/contact-phones.csv`). **Every new area gets contact numbers** (owner, 2026-12-22: "done for every region
  we add in the future"; the robot pulls fresh numbers weekly). The weekly robot picks it up by itself.
- The panel has tabs to switch view; list views have a summary, house-type buttons and a folded list.
- **ZIP search** (owner's request, 2026-12-27; old oxfordvacancies.com filtered by ZIP): typing a 5-digit ZIP in the search box,
  in any view, shows the houses in that ZIP and around it on the map and as a list sorted nearest first, with buttons
  ZIP only / 5 / 10 / 25 mi (default 5) and Clear. The ZIP's middle is the average of the area's houses in it, else an
  OpenStreetMap lookup. Goes in the link as `&zip=76110&mi=5`. The list unfolds on computers, stays folded on phones.
- House-type buttons (owner's request, 2026-12-07): All / Men / Women / Women + Children, from `HouseTypes` in
  `js/views.js`. "Women" includes Women & Children houses; "Women + Children" shows only those. A type with no
  houses in the area is hidden. The choice goes in the link as `&type=men|women|women-children`.

**Map defaults**
- **Fort Worth stays first** in the area list and is what shows behind the start window. Do not change that.
- **Dallas is ONE menu entry, named just "Dallas"** (owner, 2026-12-20: "one simplified view... KISS"; 2026-12-21: not
  "Dallas Citywide", "it should just be Dallas"): id `dallas-area`, all
  98 houses of Dallas, Collin, Denton and Grayson counties (the Dallas Citywide chat's area) in `data/dallas/houses.csv`,
  with `data/dallas/counties.json` naming each house's county. The old county areas `dallas`, `collin`, `denton` are
  hidden and carry `"openAs": "dallas-area"`, so old links (printed handouts' QR codes) open the Dallas area instead. Don't add more Dallas
  menu entries. Chapters (2, 3, 4, 16, 22, 23, 24, 34, 35, 36, 39, 42, 43) came from the owner's meetup sheet,
  corrected 2026-12-21 from the Citywide chat (Highlander, Far Hills, Merit → 22; Clover Haven → 34; Grayson's 3
  houses → 36). Hillcrest Oaks has no chapter (gray "?" pin). Denison's and Patriot's pins/addresses
  look off (check_addresses flags); not changed yet. Dallas-area dues rates are unknown, so none are shown.
  Fort Worth stays first, so it's the default.
- **Midland–Odessa** (id `midland-odessa`, added 2026-11-21): 9 houses in Midland + Ector counties, all
  Chapter 32 (from the owner). Dues rate unknown. Re-import with
  `python3 scripts/import_oxfordvacancies.py data/midland-odessa/houses.csv Midland Ector`.
- **Waco** (id `waco`, added 2026-12-29 at the owner's request): the 4 houses oxfordvacancies.com lists in McLennan County
  (Lake Haven, Marble, New Road, Sanger; none in nearby counties). All **Chapter 33** (owner, 2026-12-29). Contact numbers,
  vacancies and a parole page `waco-parole/` (owner adds parole answers from the weekend of 2027-01-02). Lake Haven's and
  Sanger's pins sit on corner streets (check_addresses flags); addresses are right. Re-import with
  `python3 scripts/import_oxfordvacancies.py data/waco/houses.csv McLennan`.
- A region can be hidden with `"hidden": true` (no dropdown entry; opens only via `?region=<id>`). Use
  that for any new area until the owner supplies its chapters, and un-hide only when they say so.
- `meetup.html?region=<id>&text=<phone>` prints a one-page names-only sheet with chapter boxes for
  meetups. Never commit the owner's phone number; it goes only in the link.

**Chapter data**
- Chapter numbers come **only from the owner**. Never guess or infer a house's chapter.
  Fort Worth chapters: 10, 14, 18, 28, 41, 44.
  **Coming:** Shinedown, a Women & Children ("Mommy and me") house, joins **Chapter 28** in January 2027 (owner, 2026-12-27).
  Add it when it shows up on oxfordvacancies.com (the robot's "NEW HOUSE?" line) or the owner gives the address. Chapters can share a neighborhood (10 and 28 both
  cover the southwest), and a chapter can include a distant house (41 includes Big Bend, Wichita Falls).
- A house with no chapter yet stays blank in the CSV (it shows as a gray "?" pin).
- Without official boundaries, shaded areas are "nearest house within 2 km" territories, not convex hulls.

**Beds and dues**
- Each house's `beds` column is the bed count from oxfordvacancies.com's capacity (`cap`) field. The site stopped
  listing capacity (noticed 2026-12-21), so the importer now keeps the count already in the CSV; houses added since
  (Grayson's 3) have no count, and the handout leaves "beds" off a chapter with none.
- Each chapter's dues rate is `duesPerBed` in `data/regions.json`, given by the owner (Fort Worth:
  41 = $45, 18 = $40, 28 = $55 (updated 2026-12-27), 10/14/44 = $35). Chapter dues = beds × rate. The owner didn't say the period
  (monthly etc.), so don't label one. Never guess a rate for a chapter the owner hasn't given.
- The map's chapter list and the handout show houses, beds, and dues per chapter; the handout lists each
  house's bed count before its M/W tag.

**Addresses**
- oxfordvacancies.com (the source) has address errors, e.g. Downey is 1704 Downey **Dr**, listed as Rd.
- After importing houses, run `scripts/check_addresses.py` (Census geocoder + OpenStreetMap
  pin check). Fix only what Census and the map pin both confirm; ask the owner about conflicts.
- Record every fix in `data/corrections.csv`. `scripts/import_oxfordvacancies.py` re-applies
  them on every re-import, so never hand-edit an address without also adding a correction row.
- Import only house name, address, gender, **house** phone and coordinates. Do not import contact
  people's names or personal cell numbers **into this public repo or the site**. One exception, by the
  owner's decision (2026-12-03): `data/fort-worth/contact-phones.csv` (house name + the contact number that
  oxfordvacancies.com lists publicly, no names) for the parole page. The owner's private call sheet holds
  contact names and numbers; keep those private.

**Printable handout** (`print.html` → `handouts/fort-worth-chapters.pdf` + `.png`)
- One US Letter page: header, map of the whole region, then one card per chapter listing its houses,
  footer with a QR code to the live site.
- Each house line is **name · street address · ZIP · beds · M/W/W+C tag**. No city, because cities got cut off.
  Street types and directions use USPS abbreviations (Drive→Dr, Northeast→NE), but only for the
  street type and direction, so names like "Trail Lake Dr" stay intact.
- **Nothing may be cut off.** Cards auto-shrink street text slightly to fit. After regenerating, check
  `data-truncated` is empty (`chromium --headless --dump-dom …/print.html | grep data-truncated`),
  the PDF is exactly 1 page, and the QR decodes (`zbarimg`).
- Keep it pretty: the owner cares about clean, aligned formatting.
- Regenerate the handout whenever house data, chapters or addresses change.
- Any area works: `print.html?region=dallas` → `handouts/dallas-county-chapters.pdf` (2 pages: cards that
  don't fit under the map move to a "continued" page), `?region=denton` → `handouts/denton-county-chapters.pdf`.
  County views note a chapter's houses in other counties; houses with no chapter get a gray "No chapter" card;
  non-default areas' QR codes link to `?region=<id>`. Fort Worth keeps its one-page grid layout.

**Dallas chapter worksheet** (`worksheet.html?region=dallas` → `handouts/dallas-chapter-worksheet.pdf`)
- A paper form for Dallas leadership: page 1 has a numbered map and instructions, then a numbered house
  list grouped by county and city with a "Ch." box. Close-up maps come from `closeups` in `regions.json`.
- Same rules as the handout: nothing cut off (`data-truncated` empty), clean formatting.
- The online equivalent is a Google Sheet in the owner's Drive (link in Claude's memory, not in this public
  repo). When the owner says it's filled in, read it, update `data/dallas/houses.csv`, check the
  notes for address fixes, preview at `?region=dallas`, and un-hide only with the owner's OK.

**Vacancies (automatic, weekly)** (owner's request, 2026-12-07)
- `.github/workflows/vacancies.yml` runs `scripts/update_vacancies.py` every Monday 12:00 UTC (and on demand:
  GitHub → Actions → "Weekly vacancies" → Run workflow). It writes `data/<area>/vacancies.csv` (name,
  has_vacancy, interview, updated, pulled) and refreshes `data/fort-worth/contact-phones.csv`, commits as
  github-actions[bot] and pushes. **So `git pull --rebase` before committing locally.**
- oxfordvacancies.com only says yes/no ("Has vacancies") since its update; there's no bed count. If a count
  ever appears, add an `open_beds` column: the map shows it when present.
- A house's listing not updated in 30+ days is flagged "Not updated since …"; if the whole file is 10+ days
  old (robot broken), the vacancies view says the list may be out of date.
- The robot also keeps each house's **type** (Men / Women / Women & Children) matching oxfordvacancies.com and
  prints "TYPE CHANGED" lines (added 2026-12-14 after Lake Worth showed as a women's house for weeks; it's a
  men's house). If the source itself is wrong, add a `gender` row to `data/corrections.csv`: it wins.
- New houses on oxfordvacancies.com aren't added automatically (they need a chapter from the owner); the
  robot's log prints "NEW HOUSE?" lines.

**Plain pages for search engines and AI** (owner's go-ahead 2026-12-21; plan in the git-ignored `search-fix-*.md`)
- The map draws itself with code, which most crawlers can't read. `scripts/build_pages.py` writes the same facts as
  plain HTML: `/fort-worth/`, `/dallas/`, `/midland-odessa/` (one per visible area), `/chapters/chapter-<n>/`,
  `/houses/<house>-<city>/`, the parole pages `/fw-parole/` and `/dallas-parole/` (from `scripts/templates/parole.html`;
  **edit the template, not the pages**), `404.html` and `sitemap.xml` (with real "last changed" dates).
- **Run it after any data change** (parole answers, chapters, houses). The Monday robot runs it after the vacancy update.
  Never hand-edit the generated folders; `houses/` and `chapters/` are rebuilt from scratch each time.
- **Phone numbers everywhere (map popups and lists, plain pages, parole pages) are the contact number oxfordvacancies.com
  lists for the house, not the house phone** (owner, 2026-12-22: house phones go unanswered). Areas without a
  `contactPhonesCsv` fall back to the house phone. New areas always get one (see "To add an area").
  No dues on these pages (people would read them as rent). The site address is `SITE` in the script, in one place,
  because the owner plans to move to an easier domain someday (keep the old one with 301 redirects then).
- Google Search Console is verified (Domain property, Porkbun TXT record, 2026-12-21). `robots.txt` welcomes all crawlers.

**Site design** (owner's request, 2026-12-03: "sleek, clean and modern, additional info hidden by default")
- Full-screen grey map with one floating panel (top sheet on phones): area picker, view tabs, search, then
  for the chapter map: chapter chips (tap to hide/show), folded "Houses, beds & dues"; for list views: a
  summary, Men/Women filter, folded list; then folded "About this map". Keep new info folded away by
  default; don't add always-visible boxes. System fonts only (no Google Fonts on the site, for privacy).

**How to work with the owner**
- The owner is not a developer. Explain in plain language and avoid jargon.
- When they say "just planning" or "make no changes", give a plan and change nothing.
- Pushing to GitHub publishes publicly. Ask before pushing unless they've said to push.
- Keep it free: GitHub Pages, OpenStreetMap tiles, no paid APIs. Prefer privacy-friendly choices,
  because visitors are people in recovery (no tracking cookies, no IP-geolocation services).

**Parole spots** (owner's request, 2026-11-27)
- Every house has 1 parole spot except **Downey**, which can have more. Open beds on oxfordvacancies.com
  are not parole spots (a house can have open beds while its parole spot is taken).
- **The weekly steps are in the project skill `weekly-parole-spots`** (`.claude/skills/`, git-ignored because
  it points at private data). In short: refresh contacts → update the sheet → owner texts/calls → publish → flyer.
- The owner asks each Fort Worth house weekly using a private Google Sheet, "Fort Worth Parole Spot
  Calls" (link in Claude's memory, never in this repo). It has contact names/phones from oxfordvacancies.com,
  because house phones go unanswered. Since 2026-12-13 an Apps Script in that sheet texts every house once
  from the owner's own phone and logs the replies (P sent, Q reply, R reply time); answers from the Citywide
  group chat or calls are typed into J (Open / No / Taken), which wins over the reply. K (count, Downey only),
  M (date called), O (OK to text). Setup details are in the skill.
- **Answers never carry over** (owner, 2026-12-13): every week clear J, K, M, N before texting, and a house with
  no answer this week shows nothing.
- Texting consent: all Fort Worth and Burleson houses agreed at a local meeting (reported 2026-12-03).
  Big Bend (Wichita Falls) and any new house: ask first.
  Dallas County (2026-12-20): the owner says those houses agreed by listing their numbers on oxfordvacancies.com.
  Dallas has its own private sheet and texting script, with different wording (details in the skill).
- **Dallas parole round** (first round 2026-12-20; Dallas, Collin, Denton and Grayson counties, per the Citywide chat):
  answers go into `data/dallas/houses.csv` with the same `apply_parole.py`, so the Parole view lights up in the
  Dallas area. Flyer: `parole.html?region=dallas-area` (optional coverage note: `flyerNote` in regions.json;
  it describes 2026-12-20's partial round, so update or delete it next round) → `private/dallas-open-parole-spots-<date>.png`; contacts from
  `private/dallas-area-contacts.csv`. Public Dallas contact numbers are approved (owner, 2026-12-21: approval from all chapters in the TNRA area),
  but no public Dallas contact-numbers file or /dallas-parole page exists yet.
- Contacts change weekly: before every round, `python3 scripts/fetch_contacts.py data/fort-worth/houses.csv
  private/fort-worth-contacts.csv data/fort-worth/contact-phones.csv` (the weekly robot also refreshes the
  public numbers file), then copy the fresh contacts into the sheet. `private/` is git-ignored;
  contact names and cell numbers must never be committed.
- To publish a week's answers: read the sheet's Calls tab, save it as CSV in `private/`, then
  `python3 scripts/apply_parole.py private/calls.csv data/fort-worth/houses.csv`, then `python3 scripts/build_pages.py`. That writes only `parole`
  (open spots, 0 = taken) and `parole_date` (YYYY-MM-DD), from J first, else the text reply (a yes without
  "full"/"using"/"no", the same rule as the sheet's counters). No answer or an unclear one clears the house.
- An answer stays up with its date until the next round replaces it (owner, 2026-12-21: no time limit; `Geo.parole`
  in js/geo.js and `scripts/build_pages.py`): a small green dot on
  the pin, a line in the popup, and the **Parole** view (`?view=parole`). **The Parole view is never greyed out
  for Fort Worth** (owner, 2026-12-13; any region with `parolePage`): with no recent answers it says this week's
  answers aren't in yet. Other areas stay greyed out ("Not tracked in this area yet") until they have data.
- **Web page `oxfordchapters.com/fw-parole/`** (written by `scripts/build_pages.py`, owner's request 2026-12-03): only houses
  with an open spot, with address, Call and Directions buttons, a Men/Women filter and a map folded away.
  It reads `data/fort-worth/houses.csv`, so pushing a week's answers updates it. Its phone number is each house's
  **contact phone** from `data/fort-worth/contact-phones.csv` (owner's decision 2026-12-03: show the same contact
  number oxfordvacancies.com lists publicly, refreshed weekly). That file holds house name + number only, never
  contact names or notes. Refresh it with the third argument of `scripts/fetch_contacts.py` before each publish.
- Weekly flyer for the community: `parole.html` → `private/fort-worth-open-parole-spots-<date>.png` (also
  copied to ~/Downloads). Only houses with an open spot, each with address and contact phone (read from
  `private/`; falls back to the house phone). Because of the contact numbers, the image stays out of the repo.
  **The flyer is always delivered as a PNG image, never a PDF** (owner, 2026-12-14); any PDF is only a temporary step.
  Check `data-phones="contact"`, `data-fit="overflow=false"`, `data-truncated=""`, 1 page, QR decodes.
  `print.html?parole=1` is the older all-houses version without phones.
- CSV column names must be lowercase-safe: `Geo.parseCsv` lowercases headers.
- Twilio texting: shelved on 2026-12-13 (texts now go from the owner's phone instead). `privacy.html` and
  `terms.html` were made for that registration; keep them (SMS section, "Message and data rates may apply",
  STOP/HELP, the no-sharing sentence). The prepared answers stay in the `weekly-parole-spots` skill.

## Open items (decided against or still pending)
- Region by visitor IP: decided against (inaccurate at Fort Worth vs. Dallas distance, privacy cost).
  Suggested instead: a "Near me" button (browser location), remembering the last region, per-region links.
- Mass-texting house contacts for chapter info: advised against (unsolicited automated SMS rules,
  poor fit). Better: ask the Texas state association or chapter officers for a roster, or add an
  opt-in "report your chapter" form.
- IndexNow (possible future change, owner 2026-12-21): a key file on the site, plus the Monday robot (and parole
  publishing) sending Bing the changed pages, so the owner never submits URLs by hand. Not set up yet. Google has no
  such API for normal pages; it relies on sitemap.xml (written with real lastmod dates by build_pages.py).
- Search Console API (reports only, needs a Google Cloud setup by the owner): possible later, to read search numbers.
- Traffic stats: GoatCounter (cookie-free, anonymous), added 2026-12-21. Dashboard oxfordchapters.goatcounter.com, owner-only.
- Cloudflare (added 2026-12-21, owner's own free account) sits in front of GitHub Pages to show bot / AI-crawler traffic
  (AI Crawl Control, Analytics). DNS lives in Cloudflare now, not Porkbun: GitHub's 4 A + 4 AAAA + `www` CNAME are proxied;
  the 2 MX (Porkbun email forwarding), SPF and google-site-verification TXT records are DNS only. SSL/TLS mode **Full**
  (not Flexible: redirect loop; not Full strict). **AI crawlers stay allowed**: don't turn on Cloudflare's AI-bot blocking,
  its managed robots.txt, or Bot Fight Mode (the point of the search work is that AI tools can read the site).
  The counter script is on the public pages (index, about, privacy, terms, and every page build_pages.py writes), not on
  the print/flyer pages. privacy.html describes what it records. Bots aren't counted there (Cloudflare shows them).
- Custom domain: oxfordchapters.com, bought Nov 2026 (Porkbun). Hosting stays on GitHub Pages (free);
  AWS was considered and isn't needed for a static site.

## Useful commands
```sh
python3 scripts/update_vacancies.py                                                      # what the Monday robot runs
python3 scripts/import_oxfordvacancies.py data/dallas/houses.csv Dallas Denton Collin Grayson   # refresh houses, keeps chapters + corrections
python3 scripts/check_addresses.py data/fort-worth/houses.csv data/dallas/houses.csv    # ~5 min, writes address_check.csv
python3 scripts/geocode.py data/<region>/houses.csv                                     # fill missing lat/lng for hand-added houses
```
