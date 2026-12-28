(async () => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const map = L.map('map', { zoomControl: false });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  // Keep houses out from under the floating panel (left side on computers, top on phones).
  const panelPad = () => {
    const r = $('panel').getBoundingClientRect();
    return innerWidth <= 720 ? { paddingTopLeft: [24, r.height + 24], paddingBottomRight: [24, 24] }
                             : { paddingTopLeft: [r.right + 24, 24], paddingBottomRight: [60, 24] };
  };
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const state = {
    region: null,
    chapters: new Map(),   // id -> { info, layer, label, feature(s), visible, markers }
    houses: [],
    usesBoundaries: false,
    layerGroup: L.layerGroup().addTo(map),
    lookupMarker: null,
    selected: null,
    view: null,            // one of window.Views (js/views.js)
    type: HouseTypes[0],   // list views: All / Men / Women / Women + Children (js/views.js)
    near: null,            // ZIP search: { zip, pt: [lng, lat], mi } (0 mi = that ZIP only)
  };
  const NEAR_MILES = [0, 5, 10, 25];  // ZIP search distance buttons; 5 mi is the default
  let activeIdx = -1, currentResults = [];  // search results state
  const UNASSIGNED = '?';
  const TERRITORY_KM = 2;

  const { regions } = await fetch('data/regions.json').then(r => r.json());
  const select = $('region-select');
  const params = new URLSearchParams(location.search);
  state.type = HouseTypes.find(t => t.id === params.get('type')) || HouseTypes[0];
  // Regions marked "hidden" (e.g. no chapter info yet) aren't offered in the dropdown,
  // but can still be opened directly with ?region=<id>.
  // A link with ?region= (handout QR codes, shared links) opens straight to the map; the plain
  // address shows the start window, where the visitor picks an area and what to see.
  // Retired areas (old Dallas, Collin, Denton links on printed handouts) open their replacement ("openAs"),
  // so there's only ever one Dallas view in the menu (owner, 2026-12-20).
  let urlRegion = regions.find(r => r.id === params.get('region'));
  if (urlRegion?.openAs) urlRegion = regions.find(r => r.id === urlRegion.openAs) || urlRegion;
  const startRegion = urlRegion || regions.find(r => !r.hidden) || regions[0];
  const listed = regions.filter(r => !r.hidden || r === startRegion);
  const menuName = r => r.menuName || r.name;
  select.innerHTML = listed.map(r => `<option value="${esc(r.id)}">${esc(menuName(r))}</option>`).join('');
  select.hidden = listed.length < 2;
  select.addEventListener('change', () => loadRegion(regions.find(r => r.id === select.value), state.view?.id));


  async function fetchCsv(path) {
    try {
      const r = await fetch(path);
      return r.ok ? Geo.parseCsv(await r.text()) : [];
    } catch { return []; }
  }
  const isoDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
  const shortDate = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  async function loadRegion(region, viewId = 'all', { updateUrl = true } = {}) {
    state.region = region;
    state.layerGroup.clearLayers();
    state.chapters.clear();
    clearSelection();
    $('sample-banner').hidden = !region.sampleData;
    map.setView(region.center, region.zoom);

    const csv = await fetch(region.housesCsv).then(r => r.text());
    state.houses = Geo.parseCsv(csv).map(row => ({
      ...row,
      slug: slug(row.name || row.address),
      pt: [parseFloat(row.lng), parseFloat(row.lat)],
    })).filter(h => Number.isFinite(h.pt[0]) && Number.isFinite(h.pt[1]));
    // Weekly vacancies (scripts/update_vacancies.py) and public contact numbers, if this area has them.
    const vac = Object.fromEntries((region.vacanciesCsv ? await fetchCsv(region.vacanciesCsv) : []).map(r => [r.name, r]));
    const contact = Object.fromEntries((region.contactPhonesCsv ? await fetchCsv(region.contactPhonesCsv) : []).map(r => [r.name, r.contact_phone]));
    for (const h of state.houses) {
      const v = vac[h.name];
      if (v) {
        const updated = isoDate(v.updated);
        h.vacancy = {
          has: v.has_vacancy === '1' || (parseInt(v.open_beds, 10) || 0) > 0,
          beds: parseInt(v.open_beds, 10) || null,
          interview: v.interview, updated, pulled: isoDate(v.pulled),
          when: updated ? shortDate(updated) : '',
          stale: !updated || (Date.now() - updated) / 864e5 > 30,
        };
      }
      if (contact[h.name]) h.contactPhone = contact[h.name];
    }
    // Houses whose chapter is blank (or not a known chapter) go in an "unassigned" group.
    const known = new Set(region.chapters.map(c => c.id));
    // A region can be one county of a shared house list (e.g. Dallas, Collin and Denton all use
    // data/dallas/houses.csv). Chapters that also have houses in another county get a note.
    state.spill = [];
    if (region.counties) {
      const countyOf = await fetch(region.countiesJson).then(r => r.json()).catch(() => ({}));
      const inRegion = h => region.counties.includes(countyOf[h.name]);
      const outside = {};
      for (const h of state.houses) if (!inRegion(h) && known.has(h.chapter)) {
        const k = h.chapter + '|' + countyOf[h.name];
        outside[k] = (outside[k] || 0) + 1;
      }
      state.spill = Object.entries(outside).map(([k, n]) => { const [ch, county] = k.split('|'); return { ch, county, n }; })
        .sort((a, b) => a.ch - b.ch);
      state.houses = state.houses.filter(inRegion);
    }
    for (const h of state.houses) if (!known.has(h.chapter)) h.chapter = UNASSIGNED;

    let boundaryFeatures = [];
    if (region.boundaries) {
      try {
        const gj = await fetch(region.boundaries).then(r => r.json());
        boundaryFeatures = gj.features || [];
      } catch { /* no boundaries file yet */ }
    }
    state.usesBoundaries = boundaryFeatures.length > 0;

    // Without official boundaries, each house gets a "territory": the area nearer to it
    // than to any other house (capped at TERRITORY_KM). Unassigned houses take part so
    // that a chapter's color never spreads over a house we don't know about.
    if (!state.usesBoundaries) {
      Geo.territories(state.houses.map(h => h.pt), TERRITORY_KM)
        .forEach((ring, i) => { state.houses[i].territory = ring; });
    }

    for (const info of region.chapters) {
      const houses = state.houses.filter(h => h.chapter === info.id);
      let features = boundaryFeatures.filter(f => String(f.properties?.chapter) === info.id);
      const rings = houses.map(h => h.territory).filter(Boolean);
      if (!state.usesBoundaries && rings.length) {
        features = [{ type: 'Feature', properties: { chapter: info.id },
          geometry: { type: 'MultiPolygon', coordinates: rings.map(r => [r]) } }];
      }
      const layer = L.geoJSON(features, { style: baseStyle(info), interactive: true })
        .on('click', () => focusChapter(info.id));
      const ch = { info, features, layer, houses, markers: [], visible: true, label: null };
      if (features.length && state.usesBoundaries) {
        const c = layer.getBounds().getCenter();
        ch.label = L.tooltip({ permanent: true, direction: 'center', className: 'chapter-label' })
          .setLatLng(c).setContent(`<span style="color:${info.color}">Ch ${esc(info.id)}</span>`);
      }
      state.chapters.set(info.id, ch);
    }
    const unassigned = state.houses.filter(h => h.chapter === UNASSIGNED);
    if (unassigned.length) {
      state.chapters.set(UNASSIGNED, {
        info: { id: UNASSIGNED, name: 'No chapter yet', color: '#8a8f98' },
        features: [], layer: L.geoJSON(null), houses: unassigned, markers: [], visible: true, label: null,
      });
    }

    for (const h of state.houses) {
      h.marker = L.marker([h.pt[1], h.pt[0]], { title: h.name })
        .bindPopup(popupHtml(h))
        .on('click', () => selectHouse(h, { pan: false }));
      state.chapters.get(h.chapter)?.markers.push(h.marker);
    }

    renderLegend();
    const assignedCount = state.houses.filter(h => h.chapter !== UNASSIGNED).length;
    $('area-note').textContent = state.usesBoundaries
      ? 'Shaded areas are official chapter boundaries.'
      : assignedCount
        ? `Shaded areas are approximate: each spot is colored by its nearest house (within ${TERRITORY_KM} km).`
        : 'No houses have a chapter assigned yet, so chapter areas can’t be drawn.';
    if (state.spill.length) $('area-note').textContent += ' Also: ' + state.spill
      .map(x => `Chapter ${x.ch} has ${x.n} more house${x.n === 1 ? '' : 's'} in ${x.county} County`).join('; ') + '.';
    $('search').value = '';
    state.near = null;
    applyView(viewId, { updateUrl });
  }

  // ---- Views (js/views.js): which houses show, and how ----
  const isList = () => !!state.view?.match;
  // The panel shows a house list in the list views, and in any view while a ZIP search is on.
  const showList = () => isList() || !!state.near;
  const genderOk = h => state.type.match(h.gender || '');
  const nearOk = h => !state.near || h.zip === state.near.zip || (state.near.mi > 0 && h.nearMi <= state.near.mi);
  const shownHouses = () => state.houses.filter(h =>
    (!isList() || state.view.match(h)) && (!showList() || genderOk(h)) && nearOk(h));
  const viewOk = v => v.available(state.houses, state.region);
  const reason = v => typeof v.unavailable === 'function' ? v.unavailable(state.houses, state.region) : (v.unavailable || 'Not available here');

  function applyView(id, { updateUrl = true, fit = true } = {}) {
    const fallback = Views.find(v => !v.match) || Views[Views.length - 1];
    let view = Views.find(v => v.id === id);
    if (!view || !viewOk(view)) view = fallback;
    state.view = view;
    clearSelection();
    if (map.closePopup) map.closePopup();
    $('view-title').textContent = view.title;
    // Only a link that picks an area or view gets its own tab title; the plain address keeps the page's
    // own title, which is what search engines show.
    if (/[?&](region|view)=/.test(location.search)) document.title = `${view.title} · ${menuName(state.region)} · Oxford House`;
    $('list-view').hidden = !showList();
    $('chapters-view').hidden = isList();
    $('stats-more').hidden = isList();
    renderTabs();
    renderTypes();
    drawLayers();
    if (showList()) renderList();
    renderNear();
    if (fit) fitShown();
    if (updateUrl) setUrl();
    renderResults($('search').value);
  }

  function drawLayers() {
    state.layerGroup.clearLayers();
    if (!isList()) {
      // Chapter map: areas first so pins sit on top; hidden chapters stay hidden.
      for (const ch of state.chapters.values()) if (ch.visible) {
        state.layerGroup.addLayer(ch.layer);
        if (ch.label) state.layerGroup.addLayer(ch.label);
      }
    }
    for (const h of shownHouses()) {
      if (!isList() && state.chapters.get(h.chapter)?.visible === false) continue;
      h.marker.setIcon(iconFor(h, h === state.selected));
      state.layerGroup.addLayer(h.marker);
    }
  }

  // Frame the view on the region itself, so a far-off house (e.g. Wichita Falls) doesn't zoom the
  // whole map out.
  function fitShown() {
    if (state.near) {  // ZIP search: frame the houses found, or the ZIP itself if none
      const pts = shownHouses().map(h => [h.pt[1], h.pt[0]]);
      if (pts.length > 1) map.fitBounds(pts, { ...panelPad(), maxZoom: 14, animate: false });
      else map.setView(pts[0] || [state.near.pt[1], state.near.pt[0]], 13, { animate: false });
      return;
    }
    const center = [state.region.center[1], state.region.center[0]];
    const near = shownHouses().filter(h => Geo.distanceKm(center, h.pt) <= (state.region.radiusKm || 60))
      .map(h => [h.pt[1], h.pt[0]]);
    // No animation: a zoom still running would swallow the next one (e.g. a ZIP search right after loading).
    if (near.length > 1) map.fitBounds(near, { ...panelPad(), maxZoom: 14, animate: false });
    else if (near.length) map.setView(near[0], 13, { animate: false });
    else map.setView(state.region.center, state.region.zoom, { animate: false });
  }

  function setUrl() {
    const url = new URL(location.href);
    url.searchParams.set('region', state.region.id);
    url.searchParams.set('view', state.view.id);
    if (isList() && state.type.id !== 'all') url.searchParams.set('type', state.type.id); else url.searchParams.delete('type');
    if (state.selected) url.searchParams.set('house', state.selected.slug); else url.searchParams.delete('house');
    if (state.near) { url.searchParams.set('zip', state.near.zip); url.searchParams.set('mi', state.near.mi); }
    else { url.searchParams.delete('zip'); url.searchParams.delete('mi'); }
    history.replaceState(null, '', url);
  }

  function renderTabs() {
    $('view-tabs').innerHTML = Views.map(v => {
      const ok = viewOk(v);
      return `<button type="button" role="tab" data-view="${esc(v.id)}" aria-selected="${v === state.view}"
        ${ok ? '' : `disabled title="${esc(reason(v))}"`}>${esc(v.short)}</button>`;
    }).join('');
    $('view-tabs').querySelectorAll('button:not([disabled])').forEach(b =>
      b.addEventListener('click', () => applyView(b.dataset.view)));
  }

  const TAGS = { 'Men': 'M', 'Women': 'W', 'Women & Children': 'W+C', 'Men & Children': 'M+C' };
  const tagOf = h => TAGS[h.gender] || (h.gender || '').slice(0, 1);
  const tagClass = h => ({ 'M': 'M', 'W': 'W', 'W+C': 'WC', 'M+C': 'MC' }[tagOf(h)] || '');
  const telLink = (n, text = n) => `<a href="tel:${esc(n.replace(/[^\d+]/g, ''))}">${esc(text)}</a>`;

  function renderList() {
    const v = state.view;
    const houses = shownHouses().sort(state.near ? (a, b) => a.nearMi - b.nearMi
      : v.sort || ((a, b) => a.name.localeCompare(b.name)));
    const sum = v.summary ? v.summary(houses, state.region, state.houses)
      : { big: houses.length, text: `house${houses.length === 1 ? '' : 's'}` };
    if (state.near) sum.text += ` ${nearLabel()}`;
    // ZIP search in Vacancies/Parole: name the nearby houses this view leaves out, so a house
    // that's full this week isn't mistaken for missing (owner, 2026-12-27: Periscope in 76137).
    if (state.near && isList()) {
      const others = state.houses.filter(h => nearOk(h) && genderOk(h) && !v.match(h))
        .sort((a, b) => a.nearMi - b.nearMi);
      if (others.length) {
        const names = others.slice(0, 6).map(h => h.name).join(', ') + (others.length > 6 ? ` and ${others.length - 6} more` : '');
        const why = v.id === 'parole' ? 'no open parole spot reported' : 'no vacancy listed';
        sum.also = `Also ${nearLabel()}, ${why}: ${names}. See them under All houses.`;
      }
    }
    const link = v.link?.(state.region);
    $('view-summary').innerHTML = `
      <div class="summary-top"><b>${esc(sum.big)}</b><span>${esc(sum.text)}</span></div>
      ${sum.note ? `<p>${esc(sum.note)}</p>` : ''}
      ${sum.warn ? `<p class="warn">${esc(sum.warn)}</p>` : ''}
      ${sum.also ? `<p class="summary-also">${esc(sum.also)}</p>` : ''}
      ${link ? `<a class="summary-link" href="${esc(link.href)}">${esc(link.text)}</a>` : ''}`;
    const filtered = state.type.id !== 'all';
    $('list-summary').textContent = !houses.length ? 'No houses match'
      : filtered ? `List of ${houses.length} ${state.type.noun.replace(/ \(.*\)/, '')}` : `List of ${houses.length} house${houses.length === 1 ? '' : 's'}`;
    if (filtered) $('view-summary').insertAdjacentHTML('beforeend', `<p class="summary-filter">Showing ${esc(state.type.noun)} only</p>`);
    $('house-list').innerHTML = houses.map((h, i) => {
      const phone = h.contactPhone || h.phone;
      const ch = state.chapters.get(h.chapter)?.info.name;
      const detail = v.detail ? v.detail(h) : (h.chapter === UNASSIGNED ? 'No chapter yet' : ch || '');
      const dist = state.near ? (h.zip === state.near.zip ? 'in this ZIP' : `${h.nearMi.toFixed(1)} mi away`) : '';
      const vac = h.vacancy && v.id === 'vacancies'
        ? (h.vacancy.stale ? `<span class="warn">Not updated since ${esc(h.vacancy.when || 'unknown')}</span>` : `Updated ${esc(h.vacancy.when)}`) : '';
      return `<li data-i="${i}">
        <div class="hl-top"><button type="button" class="hl-name">${esc(h.name)}</button>
          <span class="tag ${tagClass(h)}">${esc(tagOf(h))}</span></div>
        <div class="hl-detail">${esc(detail)}</div>
        <div class="hl-meta">${esc([h.address, h.city, h.zip].filter(Boolean).join(', '))}${dist ? ' · ' + esc(dist) : ''}${vac ? ' · ' + vac : ''}</div>
        ${phone ? `<div class="hl-call">${telLink(phone, (h.contactPhone ? 'Call or text ' : 'Call ') + phone)}</div>` : ''}
      </li>`;
    }).join('');
    $('house-list').querySelectorAll('.hl-name').forEach(b =>
      b.addEventListener('click', () => selectHouse(houses[+b.closest('li').dataset.i])));
  }

  // House-type buttons (js/views.js HouseTypes); a type with no houses in this area is left out.
  function renderTypes() {
    const types = HouseTypes.filter(t => t.id === 'all' || state.houses.some(h => t.match(h.gender || '')));
    if (!types.includes(state.type)) state.type = HouseTypes[0];
    $('type-filter').innerHTML = types.map(t =>
      `<button type="button" data-t="${esc(t.id)}" aria-pressed="${t === state.type}">${esc(t.label)}</button>`).join('');
    $('type-filter').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      state.type = HouseTypes.find(t => t.id === b.dataset.t);
      $('type-filter').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
      clearSelection();
      drawLayers();
      renderList();
      renderNear();
      fitShown();
      setUrl();
      renderResults($('search').value);
    }));
  }

  // ---- Start window: pick an area, then what to see ----
  function setupStart() {
    const dlg = $('start');
    $('start-regions').innerHTML = regions.filter(r => !r.hidden).map(r => `
      <button type="button" class="opt" data-id="${esc(r.id)}">
        <span class="opt-main"><b>${esc(menuName(r))}</b></span><span class="chev" aria-hidden="true">›</span>
      </button>`).join('');
    $('start-regions').querySelectorAll('.opt').forEach(b => b.addEventListener('click', async () => {
      const r = regions.find(x => x.id === b.dataset.id);
      b.classList.add('busy');
      select.value = r.id;
      await loadRegion(r, 'all', { updateUrl: false });
      b.classList.remove('busy');
      showViews();
    }));
    $('start-back').addEventListener('click', () => step('region'));
    $('start-again').addEventListener('click', e => { e.preventDefault(); openStart(); });
  }

  function step(name) {
    $('start-step-region').hidden = name !== 'region';
    $('start-step-view').hidden = name !== 'view';
    $(name === 'region' ? 'start-regions' : 'start-views').querySelector('.opt:not([disabled])')?.focus();
  }

  function showViews() {
    $('start-area').textContent = menuName(state.region);
    $('start-views').innerHTML = Views.map(v => {
      const ok = viewOk(v);
      return `<button type="button" class="opt" data-view="${esc(v.id)}" ${ok ? '' : 'disabled'}>
        <span class="opt-main"><b>${esc(v.label)}</b><small>${esc(ok ? v.blurb : reason(v))}</small></span>
        ${ok && v.count ? `<span class="opt-count">${esc(v.count(state.houses))}</span>` : ''}
      </button>`;
    }).join('');
    $('start-views').querySelectorAll('.opt:not([disabled])').forEach(b => b.addEventListener('click', () => {
      applyView(b.dataset.view);
      $('start').close('chosen');
    }));
    step('view');
  }

  function openStart() {
    step('region');
    if (!$('start').open) $('start').showModal();
    step('region');
  }

  function baseStyle(info) {
    // Territories are many small cells: fill only, so cell edges don't clutter the map.
    return state.usesBoundaries
      ? { color: info.color, weight: 2, fillColor: info.color, fillOpacity: 0.15, opacity: 0.8 }
      : { stroke: false, fillColor: info.color, fillOpacity: 0.22 };
  }

  function pinIcon(chapter, color, selected = false, paroleOpen = false) {
    return L.divIcon({
      className: '',
      html: `<div class="pin${selected ? ' selected' : ''}" style="background:${color}">${esc(chapter)}${
        paroleOpen ? '<span class="parole-dot" title="Open parole spot"></span>' : ''}</div>`,
      iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -11],
    });
  }

  // List views: a green pin showing the house type (M, W, W+C).
  function listPin(h, selected) {
    return L.divIcon({
      className: '',
      html: `<div class="pin list-pin${selected ? ' selected' : ''}">${esc(tagOf(h))}</div>`,
      iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -11],
    });
  }

  function popupHtml(h) {
    const ch = state.chapters.get(h.chapter);
    const addr = [h.address, h.city, h.state, h.zip].filter(Boolean).join(', ');
    const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr);
    return `<strong>${esc(h.name)}</strong><br>
      <span style="color:${ch?.info.color};font-weight:700">${esc(ch?.info.name || 'Chapter ' + h.chapter)}</span>
      <span class="popup-meta">${h.gender ? ' · ' + esc(h.gender) : ''}${h.beds ? ' · ' + esc(h.beds) + ' beds' : ''}</span>
      <br><a class="popup-meta" href="${esc(maps)}" target="_blank" rel="noopener">${esc(addr)}</a>
      ${vacancyLine(h)}
      ${paroleLine(h)}
      ${h.contactPhone ? `<br><span class="popup-meta">Call or text</span> ${telLink(h.contactPhone)}`
        : h.phone ? `<br><span class="popup-meta">House phone</span> ${telLink(h.phone)}` : ''}`;
  }

  function vacancyLine(h) {
    const v = h.vacancy;
    if (!v) return '';
    const label = v.has ? (v.beds ? `${v.beds} open bed${v.beds === 1 ? '' : 's'}` : 'Has vacancies') : 'No vacancies';
    return `<br><span class="parole ${v.has ? 'open' : 'taken'}">${esc(label)}</span> <small${v.stale ? ' class="warn"' : ''}>(${
      v.when ? (v.stale ? 'not updated since ' : 'updated ') + esc(v.when) : 'date unknown'})</small>${
      v.interview ? `<br><span class="popup-meta">Interviews ${esc(v.interview)}</span>` : ''}`;
  }

  function paroleLine(h) {
    const p = Geo.parole(h);
    return p ? `<br><span class="parole ${p.open ? 'open' : 'taken'}">${esc(p.label)}</span> <small>(checked ${esc(p.when)})</small>` : '';
  }
  function paroleOpen(h) { return (Geo.parole(h)?.open || 0) > 0; }
  function iconFor(h, selected = false) {
    if (isList()) return listPin(h, selected);
    return pinIcon(h.chapter, state.chapters.get(h.chapter)?.info.color || '#777', selected, paroleOpen(h));
  }

  // Chapter chips (tap to hide/show) and, folded away, the houses/beds/dues table.
  function renderLegend() {
    $('legend').innerHTML = [...state.chapters.values()].map(ch => `
      <button type="button" class="chip" data-ch="${esc(ch.info.id)}" aria-pressed="${ch.visible}"
        title="${esc(ch.info.name)}: ${ch.houses.length} house${ch.houses.length === 1 ? '' : 's'}">
        <span class="swatch" style="background:${ch.info.color}"></span>${esc(ch.info.id === UNASSIGNED ? 'No chapter' : ch.info.id)}
      </button>`).join('');
    $('legend').querySelectorAll('.chip').forEach(b =>
      b.addEventListener('click', () => setChapterVisible(b.dataset.ch, b.getAttribute('aria-pressed') !== 'true')));
    renderStats();
  }

  function renderStats() {
    const chs = [...state.chapters.values()];
    const anyDues = chs.some(ch => ch.info.duesPerBed);
    const row = (label, houses, beds, dues, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${houses}</td><td>${beds || '–'}</td>${
      anyDues ? `<td>${dues}</td>` : ''}</tr>`;
    let html = `<tr><th>Chapter</th><th>Houses</th><th>Beds</th>${anyDues ? '<th>Dues</th>' : ''}</tr>`;
    for (const ch of chs) {
      const beds = bedsOf(ch.houses), rate = ch.info.duesPerBed;
      html += row(`<span class="swatch" style="background:${ch.info.color}"></span>${esc(ch.info.id === UNASSIGNED ? 'No chapter' : ch.info.id)}`,
        ch.houses.length, beds, rate && beds ? `${money(beds * rate)} <span class="rate">(${money(rate)}/bed)</span>` : '–');
    }
    if (chs.length > 1) {
      const dues = chs.reduce((t, ch) => t + (ch.info.duesPerBed ? bedsOf(ch.houses) * ch.info.duesPerBed : 0), 0);
      html += row('All', state.houses.length, bedsOf(state.houses), dues ? money(dues) : '–', 'total');
    }
    $('stats').innerHTML = html;
  }

  function bedsOf(houses) { return houses.reduce((n, h) => n + (parseInt(h.beds, 10) || 0), 0); }
  function money(n) { return '$' + n.toLocaleString('en-US'); }

  function setChapterVisible(id, visible) {
    const ch = state.chapters.get(id);
    ch.visible = visible;
    if (!isList()) {
      const layers = [ch.layer, ch.label, ...ch.markers].filter(Boolean);
      layers.forEach(l => visible ? state.layerGroup.addLayer(l) : state.layerGroup.removeLayer(l));
    }
    $('legend').querySelector(`[data-ch="${CSS.escape(id)}"]`)?.setAttribute('aria-pressed', visible);
  }

  function highlightChapter(id) {
    for (const ch of state.chapters.values()) {
      const on = ch.info.id === id;
      ch.layer.setStyle(id == null ? baseStyle(ch.info) : {
        ...baseStyle(ch.info),
        weight: on ? 4 : 1,
        fillOpacity: on ? 0.2 : 0.05,
        opacity: on ? 1 : 0.35,
      });
      if (on) ch.layer.bringToFront();
    }
  }

  function focusChapter(id) {
    highlightChapter(id);
    const ch = state.chapters.get(id);
    if (ch?.features.length) map.fitBounds(ch.layer.getBounds(), panelPad());
  }

  function selectHouse(h, { pan = true } = {}) {
    if (state.selected && state.selected !== h) {
      const prev = state.selected;
      prev.marker.setIcon(iconFor(prev));
    }
    // A house this view doesn't show (e.g. from an old link): switch to the full map first.
    if (state.near && !shownHouses().includes(h)) clearNear({ fit: false });
    if (isList() && !shownHouses().includes(h)) applyView('all', { fit: false });
    state.selected = h;
    const ch = state.chapters.get(h.chapter);
    if (!isList() && ch && !ch.visible) {
      setChapterVisible(h.chapter, true);
      renderLegend();
    }
    h.marker.setIcon(iconFor(h, true));
    if (!isList()) highlightChapter(h.chapter);
    if (pan) {
      map.setView(h.marker.getLatLng(), Math.max(map.getZoom(), 14), { animate: false });
      // Nudge the house out from under the panel.
      const r = $('panel').getBoundingClientRect();
      map.panBy(innerWidth <= 720 ? [0, -r.height / 2] : [-r.right / 2, 0], { animate: false });
    }
    h.marker.openPopup();
    showSelection({
      color: ch?.info.color,
      title: h.name,
      chapter: ch?.info.name || `Chapter ${h.chapter}`,
      meta: [[h.address, h.city].filter(Boolean).join(', '), h.gender, h.beds && `${h.beds} beds`].filter(Boolean).join(' · '),
      note: (isList() && state.view.detail) ? state.view.detail(h)
        : Geo.parole(h) && `${Geo.parole(h).label} (checked ${Geo.parole(h).when})`,
    });
    setUrl();
  }

  function showSelection({ color, title, chapter, meta, note }) {
    const el = $('selection');
    el.hidden = false;
    el.style.setProperty('--sel', color || 'var(--line)');
    el.innerHTML = `
      <div class="title">${esc(title)}</div>
      <div class="chapter-tag" style="color:${color || 'inherit'}">${esc(chapter)}</div>
      ${meta ? `<div class="meta">${esc(meta)}</div>` : ''}
      ${note ? `<div class="meta">${esc(note)}</div>` : ''}`;
  }

  function clearSelection() {
    if (state.selected?.marker) state.selected.marker.setIcon(iconFor(state.selected));
    state.selected = null;
    $('selection').hidden = true;
    if (state.lookupMarker) { map.removeLayer(state.lookupMarker); state.lookupMarker = null; }
  }

  // ---- Search ----
  const searchInput = $('search');
  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim();
    if (/^\d{5}$/.test(q)) { if (q !== state.near?.zip) setNear(q); }
    else if (state.near) clearNear({ keepText: true });
    renderResults(searchInput.value);
  });
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!currentResults.length) return;
      activeIdx = (activeIdx + (e.key === 'ArrowDown' ? 1 : -1) + currentResults.length) % currentResults.length;
      paintActive();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (currentResults.length) selectHouse(currentResults[Math.max(activeIdx, 0)]);
      else if (searchInput.value.trim() && !state.near) lookupAddress(searchInput.value.trim());
    } else if (e.key === 'Escape') {
      searchInput.value = ''; if (state.near) clearNear(); renderResults('');
    }
  });

  function renderResults(q) {
    if (state.near) q = '';  // a ZIP search shows its houses in the panel list instead
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    currentResults = terms.length
      ? shownHouses().filter(h => {
          const hay = `${h.name} ${h.address} ${h.city} ${h.zip} chapter ${h.chapter} ${h.gender}`.toLowerCase();
          return terms.every(t => hay.includes(t));
        }).slice(0, 12)
      : [];
    activeIdx = -1;
    $('results').innerHTML = currentResults.map((h, i) => {
      const color = state.chapters.get(h.chapter)?.info.color || '#777';
      return `<li data-i="${i}">
        ${isList() ? `<div class="pin list-pin" style="flex:none">${esc(tagOf(h))}</div>`
                   : `<div class="pin" style="background:${color};flex:none">${esc(h.chapter)}</div>`}
        <div>${esc(h.name)}<small>${esc([h.address, h.city].filter(Boolean).join(', '))}</small></div>
      </li>`;
    }).join('');
    $('results').querySelectorAll('li').forEach(li =>
      li.addEventListener('click', () => selectHouse(currentResults[+li.dataset.i])));

    const btn = $('lookup-btn');
    btn.hidden = !q.trim() || isList() || /^\d{1,5}$/.test(q.trim());
    btn.textContent = `Which chapter is “${q.trim()}” in? (look up address)`;
  }

  function paintActive() {
    $('results').querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === activeIdx));
  }

  $('lookup-btn').addEventListener('click', () => lookupAddress(searchInput.value.trim()));

  // ---- ZIP search: houses in a ZIP and around it, in every view (owner, 2026-12-27) ----
  // The ZIP's middle is the average of this area's houses in that ZIP; a ZIP with no houses is
  // looked up on OpenStreetMap. Each house gets its distance, and the list is sorted nearest first.
  let nearSeq = 0;  // so a slow ZIP lookup doesn't win over what the visitor typed since
  async function setNear(zip, mi = 5) {
    const seq = ++nearSeq;
    const inZip = state.houses.filter(h => h.zip === zip);
    let pt = inZip.length ? [inZip.reduce((t, h) => t + h.pt[0], 0) / inZip.length,
                             inZip.reduce((t, h) => t + h.pt[1], 0) / inZip.length] : null;
    if (!pt) {
      try {
        const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
          postalcode: zip, country: 'us', format: 'json', limit: '1' });
        const [hit] = await fetch(url, { headers: { Accept: 'application/json' } }).then(r => r.json());
        if (hit) pt = [parseFloat(hit.lon), parseFloat(hit.lat)];
      } catch { /* offline: fall through */ }
    }
    if (seq !== nearSeq) return;
    if (!pt) { showSelection({ title: `ZIP ${zip}`, chapter: 'ZIP code not found', note: 'Check the ZIP code and try again.' }); return; }
    for (const h of state.houses) h.nearMi = Geo.distanceKm(pt, h.pt) / 1.609;
    state.near = { zip, pt, mi: NEAR_MILES.includes(mi) ? mi : 5 };
    nearChanged();
  }

  function clearNear({ keepText = false, fit = true } = {}) {
    nearSeq++;
    state.near = null;
    if (!keepText) searchInput.value = '';
    nearChanged({ fit });
  }

  function nearChanged({ fit = true } = {}) {
    clearSelection();
    if (map.closePopup) map.closePopup();
    $('list-view').hidden = !showList();
    drawLayers();
    if (showList()) renderList();
    // Computers: unfold the list. Phones keep it folded so the map stays in view (tap to open).
    if (state.near && innerWidth > 720) $('list-more').open = true;
    renderNear();
    if (fit) fitShown();
    setUrl();
    renderResults(searchInput.value);
  }

  const nearLabel = () => !state.near ? '' : state.near.mi ? `within ${state.near.mi} mi of ${state.near.zip}` : `in ZIP ${state.near.zip}`;

  function renderNear() {
    const box = $('near');
    box.hidden = !state.near;
    if (!state.near) return;
    const n = shownHouses().length;
    box.innerHTML = `
      <div class="near-top"><span>Houses near <b>${esc(state.near.zip)}</b></span>
        <button type="button" class="near-clear" aria-label="Clear ZIP search">Clear ✕</button></div>
      <div class="seg" role="group" aria-label="How far">${NEAR_MILES.map(mi =>
        `<button type="button" data-mi="${mi}" aria-pressed="${mi === state.near.mi}">${mi ? mi + ' mi' : 'ZIP only'}</button>`).join('')}</div>
      ${n ? '' : `<p class="warn">No houses ${esc(nearLabel())} in this view. Try a wider distance.</p>`}`;
    box.querySelector('.near-clear').addEventListener('click', () => clearNear());
    box.querySelectorAll('[data-mi]').forEach(b => b.addEventListener('click', () => {
      state.near.mi = +b.dataset.mi;
      nearChanged();
    }));
  }

  // Geocode any address with OpenStreetMap Nominatim and work out its chapter.
  async function lookupAddress(q) {
    const r = state.region;
    const btn = $('lookup-btn');
    btn.disabled = true; btn.textContent = 'Looking up…';
    try {
      const query = /\b(tx|texas)\b/i.test(q) ? q : `${q}, ${r.name}, TX`;
      const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
        q: query, format: 'json', limit: '1', countrycodes: 'us',
      });
      const [hit] = await fetch(url, { headers: { Accept: 'application/json' } }).then(res => res.json());
      if (!hit) {
        showSelection({ title: q, chapter: 'Address not found', note: 'Try adding a street number or ZIP code.' });
        return;
      }
      const pt = [parseFloat(hit.lon), parseFloat(hit.lat)];
      const { id, nearest, note } = chapterForPoint(pt);
      const ch = id && state.chapters.get(id);

      if (state.lookupMarker) map.removeLayer(state.lookupMarker);
      state.lookupMarker = L.marker([pt[1], pt[0]]).addTo(map)
        .bindPopup(`<strong>${esc(hit.display_name.split(',').slice(0, 3).join(','))}</strong><br>` +
          (ch ? `<span style="color:${ch.info.color};font-weight:700">${esc(ch.info.name)}</span>` : 'No chapter found'))
        .openPopup();
      map.setView([pt[1], pt[0]], 14);
      highlightChapter(id || null);

      showSelection({
        color: ch?.info.color,
        title: hit.display_name.split(',').slice(0, 3).join(','),
        chapter: ch ? ch.info.name
          : nearest?.chapter === UNASSIGNED ? 'Chapter unknown'
          : 'Outside all chapter areas',
        note,
      });
    } catch (err) {
      showSelection({ title: q, chapter: 'Lookup failed', note: 'Check your connection and try again.' });
      console.error(err);
    } finally {
      btn.disabled = false;
      renderResults(searchInput.value);
    }
  }

  function chapterForPoint(pt) {
    if (state.usesBoundaries) {
      for (const ch of state.chapters.values()) {
        if (ch.features.some(f => Geo.pointInGeometry(pt, f.geometry))) return { id: ch.info.id };
      }
      return { id: null };
    }
    // No official boundaries: use the nearest house (same rule the shading uses).
    let best = null;
    for (const h of state.houses) {
      const km = Geo.distanceKm(pt, h.pt);
      if (!best || km < best.km) best = { km, name: h.name, chapter: h.chapter };
    }
    if (!best) return { id: null, note: 'No houses loaded.' };
    const where = `${best.name} (${best.km.toFixed(1)} km away)`;
    if (best.chapter === UNASSIGNED) {
      return { id: null, nearest: best, note: `Nearest house is ${where}, which has no chapter assigned yet.` };
    }
    if (best.km > TERRITORY_KM) {
      const name = state.chapters.get(best.chapter)?.info.name;
      return { id: null, nearest: best, note: `No house within ${TERRITORY_KM} km. Nearest is ${where}, ${name}.` };
    }
    return { id: best.chapter, nearest: best, note: `Approximate: nearest house is ${where}.` };
  }

  // ---- Start (last, so every helper above is ready) ----
  select.value = startRegion.id;
  await loadRegion(startRegion, params.get('view') || 'all', { updateUrl: !!urlRegion });
  if (/^\d{5}$/.test(params.get('zip') || '')) {
    searchInput.value = params.get('zip');
    await setNear(params.get('zip'), params.has('mi') ? +params.get('mi') : 5);
  }
  if (params.get('house')) {
    const h = state.houses.find(h => h.slug === params.get('house'));
    if (h) selectHouse(h);
  }
  setupStart();
  if (!urlRegion) openStart();
})();
