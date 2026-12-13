// What a visitor can choose to see: the buttons in the start window and the tabs at the top of
// the panel, in this order. To add a new choice later (e.g. "Women & children"), add one entry.
//
//   id          used in links: oxfordchapters.com/?region=fort-worth&view=<id>
//   label       start-window button      short   tab label      title   panel heading
//   blurb       one line under the start-window button
//   available   (houses, region) => true when this area has the data; otherwise the choice is
//               greyed out with `unavailable` (text, or (houses, region) => text) as the reason
//   count       (houses) => short text for the start window, e.g. "47 houses"
//   match       (house) => true if the house is shown. Leave it out for the full chapter map.
//   detail      (house) => the green line shown for each house in the list and popup
//   summary     (houses shown, region, all houses) => { big, text, note?, warn? } for the box at the top of the panel
//   sort        optional order for the list
//   link        optional (region) => { href, text } shown under the summary
//
// Houses carry: name, address, city, zip, gender, beds, phone, chapter, contactPhone (if any),
// vacancy ({ has, beds, interview, updated, when, stale } from oxfordvacancies.com, if loaded),
// and parole data (read with Geo.parole(house)).
window.Views = (() => {
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const paroleOpen = h => Geo.parole(h)?.open || 0;

  return [
    {
      id: 'vacancies',
      label: 'All vacancies',
      short: 'Vacancies',
      title: 'Vacancies',
      blurb: 'Houses that say they have an open bed',
      available: houses => houses.some(h => h.vacancy),
      unavailable: 'Not tracked in this area yet',
      count: houses => plural(houses.filter(h => h.vacancy?.has).length, 'house'),
      match: h => !!h.vacancy?.has,
      detail: h => (h.vacancy.beds ? plural(h.vacancy.beds, 'open bed') : 'Has vacancies') +
        (h.vacancy.interview ? ` · Interviews ${h.vacancy.interview}` : ''),
      summary: (shown, region, all) => {
        const pulled = all.map(h => h.vacancy?.pulled).filter(Boolean).sort().pop();
        return {
          big: shown.length,
          text: `house${shown.length === 1 ? '' : 's'} with vacancies`,
          note: pulled ? `From oxfordvacancies.com, checked ${pulled.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}. Call to confirm.` : '',
          warn: pulled && (Date.now() - pulled) / 864e5 > 10 ? 'This list may be out of date.' : '',
        };
      },
      sort: (a, b) => (b.vacancy.updated || 0) - (a.vacancy.updated || 0) || a.name.localeCompare(b.name),
    },
    {
      id: 'parole',
      label: 'Parole spot availability only',
      short: 'Parole',
      title: 'Parole Spots',
      blurb: 'Houses with an open parole spot this week',
      // Always open in areas where the owner tracks parole spots (region.parolePage: Fort Worth),
      // even between weekly rounds; elsewhere only when there's data (owner, 2026-12-13).
      available: (houses, region) => !!region?.parolePage || houses.some(h => Geo.parole(h)),
      unavailable: 'Not tracked in this area yet',
      count: houses => plural(houses.reduce((n, h) => n + paroleOpen(h), 0), 'open spot'),
      match: h => paroleOpen(h) > 0,
      detail: h => `${Geo.parole(h).label} · checked ${Geo.parole(h).when}`,
      summary: shown => {
        const spots = shown.reduce((n, h) => n + paroleOpen(h), 0);
        const last = shown.map(h => Geo.parole(h).checked).sort((a, b) => b - a)[0];
        return {
          big: spots,
          text: `open parole spot${spots === 1 ? '' : 's'}`,
          note: last ? `We ask every house each week. Updated ${last.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}.`
            : 'We ask every house each week. This week\'s answers aren\'t in yet.',
        };
      },
      link: region => region.parolePage && { href: region.parolePage, text: 'Open the full-page list →' },
    },
    {
      id: 'all',
      label: 'All houses',
      short: 'All houses',
      title: 'Chapter Map',
      blurb: 'Every house, colored by chapter',
      available: () => true,
      count: houses => plural(houses.length, 'house'),
    },
  ];
})();

// The house-type buttons under the summary in the Vacancies and Parole views (All / Men / Women /
// Women + Children). Same idea: add an entry to add a button. `match` gets the house's type as written
// in houses.csv ("Men", "Women", "Women & Children", "Men & Children"). A button with no houses in the
// current area is hidden. The choice goes in the link as ?type=<id> (left out for "all").
window.HouseTypes = [
  { id: 'all', label: 'All', noun: 'houses', match: () => true },
  { id: 'men', label: 'Men', noun: "men's houses", match: g => g.startsWith('Men') },
  { id: 'women', label: 'Women', noun: "women's houses (including women + children)", match: g => g.startsWith('Women') },
  { id: 'women-children', label: 'Women + Children', noun: 'women + children houses', match: g => g === 'Women & Children' },
];
