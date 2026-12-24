// Results screen: doctor list beside (or under) the map, linked both ways.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const WIDE_MARKER_ZOOM = 14.8;
const NEARBY_KM = 6;          // a doctor needs a clinic this close (by road) to be listed
const THUMB = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 10h4v11H2zM8 21V10l5-8c1.7 0 2.7 1.3 2.3 3L14.5 9H20c1.3 0 2.3 1.2 2 2.5l-1.8 8c-.2.9-1 1.5-2 1.5z"/></svg>';

const $ = id => document.getElementById(id);
const isPhone = () => document.body.classList.contains('phone');

let messageTimer;
function showMessage(text, seconds) {
  const box = $('message');
  box.textContent = text;
  box.hidden = false;
  clearTimeout(messageTimer);
  if (seconds) messageTimer = setTimeout(() => { box.hidden = true; }, seconds * 1000);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// Doctors of one speciality who pass the filters, in the chosen order.
// A doctor passes if at least one of their clinics meets the time, ETA, distance and fee choices.
// Clinics that only fail on ETA or distance come back separately, to be shown in grey.
function findDoctors(doctors, clinics, you, speciality, filters) {
  const now = indiaNow();
  const window = timeWindow(filters, now);
  const byId = new Map(clinics.map(c => [c.id, c]));
  const found = [];
  const outside = [];
  const reach = filterReach(filters, now);
  for (const doctor of doctors) {
    if (doctor.speciality !== speciality) continue;
    if (doctor.experience < filters.experience || doctor.stories < filters.stories) continue;
    if (filters.gender !== 'any' && doctor.gender !== filters.gender) continue;
    // Clinics that miss the time or fee are left out altogether.
    const matching = doctor.practices.map(p => {
      const clinic = byId.get(p.clinic);
      const trip = estimateTrip(you, clinic);
      const inWindow = window && nextSlot(p.schedule, now, window);
      const slot = inWindow || nextSlot(p.schedule, now);
      const match = (!window || !!inWindow) && FEES[filters.fee](p.fee);
      const open = !!slot && (!!window || slot.offset === 0);   // free today, or in the chosen time
      return { clinic, fee: p.fee, slot, trip, match, open };
    }).filter(p => p.match);
    const places = matching.filter(p => !reach || p.trip.km < reach.km);
    for (const place of matching) if (!places.includes(place)) outside.push({ doctor, place });
    if (!places.some(p => reach || p.trip.km <= NEARBY_KM)) continue;
    // Light blue-purple marker: the doctor is free today, but at another clinic.
    for (const place of places) place.later = !place.open && places.some(p => p.open);
    found.push({
      ...doctor,
      places,
      soonest: Math.min(...places.map(p => p.slot ? p.slot.order : Infinity)),
      nearest: Math.min(...places.map(p => p.trip.km)),
      cheapest: Math.min(...places.map(p => p.fee))
    });
  }
  const order = {
    soonest: (a, b) => a.soonest - b.soonest || a.nearest - b.nearest,
    nearest: (a, b) => a.nearest - b.nearest,
    ratings: (a, b) => b.stories - a.stories,
    experience: (a, b) => b.experience - a.experience,
    fee: (a, b) => a.cheapest - b.cheapest
  };
  return { found: found.sort(order[filters.sort]), outside, reach };
}

const initialsOf = doctor => doctor.name.replace('Dr. ', '').split(' ').map(word => word[0]).join('');

// The small doctor card shown while the mouse is on a marker.
function showPeek(marker, doctor, place) {
  const peek = $('peek');
  const { slot, clinic, trip } = place;
  const text = element('div');
  text.append(
    element('div', 'name', doctor.name),
    element('div', place.open ? 'next today' : 'next', slot ? `Next: ${slot.day}, ${slot.time}` : 'No slots this week'),
    element('div', 'clinic', clinic.name),
    element('div', 'muted', `${clinic.area} \u00b7 ${trip.km.toFixed(1)} km`)
  );
  peek.replaceChildren(element('div', 'avatar', initialsOf(doctor)), text);
  peek.hidden = false;
  // Above the marker, or below it when the filters are in the way; always inside the map.
  const area = peek.offsetParent.getBoundingClientRect();
  const pin = marker.getBoundingClientRect();
  const scale = appScale();
  const above = (pin.top - area.top) / scale - peek.offsetHeight - 14;
  const top = above >= $('filters').offsetHeight + 4 ? above : (pin.bottom - area.top) / scale + 8;
  const left = (pin.left - area.left) / scale + 25 - peek.offsetWidth / 2;
  peek.style.top = `${top}px`;
  peek.style.left = `${Math.max(8, Math.min(left, area.width / scale - peek.offsetWidth - 8))}px`;
}

const hidePeek = () => { $('peek').hidden = true; };

function cardFor(doctor, onSelect, onTick) {
  const card = element('article', 'card');
  card.dataset.id = doctor.id;
  card.tabIndex = 0;

  const head = element('div', 'card-head');
  const who = element('div');
  const name = element('button', 'name', doctor.name);
  name.type = 'button';
  who.append(name,
    element('div', 'muted', `${doctor.speciality} · ${doctor.experience} years experience`));
  const tick = element('input', 'tick');      // shown in compare mode only
  tick.type = 'checkbox';
  tick.setAttribute('aria-label', `Compare ${doctor.name}`);
  tick.addEventListener('click', event => event.stopPropagation());
  tick.addEventListener('change', () => onTick(tick.checked));
  head.append(element('div', 'avatar', initialsOf(doctor)), who, tick);
  card.append(head);
  // In compare mode a tap anywhere on the card ticks it.
  const tapped = () => $('list').classList.contains('comparing') ? tick.click() : onSelect();

  // One address at a time; doctors with several get a tab for each.
  const several = doctor.places.length > 1;
  const tabs = element('div', 'addresses');
  tabs.setAttribute('role', 'tablist');
  const block = element('div', 'place-block');

  function showPlace(index) {
    const place = doctor.places[index];
    const slot = place.slot;
    block.replaceChildren(
      element('div', 'clinic', place.clinic.name),
      element('div', 'muted', `${place.clinic.area} · ${place.trip.km.toFixed(1)} km · about ${place.trip.minutes} min`),
      element('div', 'fee', `₹${place.fee} Consultation fee at clinic`),
      element('div', place.open ? 'next today' : 'next', slot ? `Next available: ${slot.day}, ${slot.time}` : 'No slots this week')
    );
    [...tabs.children].forEach((tab, i) => tab.setAttribute('aria-selected', String(i === index)));
  }

  if (several) {
    doctor.places.forEach((place, index) => {
      const tab = element('button', 'address', `Address ${index + 1}`);
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.addEventListener('click', event => {
        event.stopPropagation();
        showPlace(index);
        onSelect(place.clinic);
      });
      tabs.append(tab);
    });
    card.append(tabs);
  }
  showPlace(0);
  card.showClinic = id => showPlace(doctor.places.findIndex(p => p.clinic.id === id));
  card.append(block);

  const score = element('div', 'score-row');
  const percent = element('span', 'percent');
  percent.innerHTML = THUMB;
  percent.append(`${doctor.recommend}%`);
  score.append(percent, element('span', 'patients', `(${doctor.stories} patients)`));
  who.append(score);        // under the speciality line

  const actions = element('div', 'card-actions');
  const profile = element('button', 'btn secondary', 'View profile');
  const book = element('button', 'btn', 'Book Clinic Visit');
  profile.type = book.type = 'button';
  const fee = element('small', 'web-only', 'No Booking Fee');   // as on Practo's website
  book.append(fee);
  actions.append(profile, book);
  card.append(actions);

  card.addEventListener('click', event => {
    if (event.target.closest('.name, .btn.secondary')) return showMessage('The doctor page is built in a later stage.', 3);
    if (event.target.closest('.btn')) return showMessage('Booking is built in a later stage.', 3);
    tapped();
  });
  card.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target === card) tapped();
  });
  return card;
}

// Room to leave around markers so the sheet and buttons do not cover them.
function mapPadding() {
  if (!isPhone()) {
    const side = document.querySelector('.app').classList.contains('collapsed') ? 0 : $('panel').offsetWidth;   // the map runs under the panel
    return { top: 145, bottom: 50, left: side + 60, right: 90 };
  }
  const sheet = Math.min($('panel').offsetHeight, $('map').offsetHeight * 0.62);
  return { top: 128, bottom: sheet + 20, left: 45, right: 70 };
}

// Where "the middle of the clear area" is, for moving to one clinic. (Passing padding to
// easeTo would stay on the map and shrink every later fit.)
function clearCentre() {
  const { top, bottom, left, right } = mapPadding();
  return [(left - right) / 2, (top - bottom) / 2];
}

function fitClinics(map, clinics, maxZoom) {
  const bounds = new maplibregl.LngLatBounds();
  for (const clinic of clinics) bounds.extend([clinic.lng, clinic.lat]);
  if (bounds.isEmpty()) return;
  map.fitBounds(bounds, { padding: mapPadding(), maxZoom });
}

function clusterMarker(map, feature, source) {
  const { point_count: count } = feature.properties;
  const button = element('button', `cluster ${source}`, String(count));
  button.type = 'button';
  button.setAttribute('aria-label', `${count} clinics, zoom in`);
  button.addEventListener('click', async event => {
    event.stopPropagation();
    const zoom = await map.getSource(source).getClusterExpansionZoom(marker.clusterId);
    map.easeTo({ center: feature.geometry.coordinates, zoom: zoom + 0.2, offset: clearCentre() });
  });
  const marker = new maplibregl.Marker({ element: button }).setLngLat(feature.geometry.coordinates);
  return marker;
}

// Clinics inside and outside the ETA or distance filter are grouped separately.
const SOURCES = ['clinics', 'outside'];

const pointsOf = clinics => ({
  type: 'FeatureCollection',
  features: clinics.map(c => ({ type: 'Feature', properties: { id: c.id }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } }))
});

async function start() {
  if (!window.maplibregl) {
    showMessage('The map could not load. Check your internet connection and reload.');
    return;
  }
  const response = await fetch('data/doctors.json');
  if (!response.ok) throw new Error(`Doctor data: ${response.status}`);
  const { you: start, clinics, doctors } = await response.json();
  let you = start;           // the chosen location; distances are measured from here
  const home = [you.lng, you.lat];

  const map = new maplibregl.Map({ container: 'map', style: STYLE_URL, center: home, zoom: 13.6, attributionControl: false });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '<a href="https://routing.openstreetmap.de/">Routes: FOSSGIS</a>' }), 'top-left');
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  const allButton = element('button', 'btn all-doctors', 'All doctors');
  allButton.type = 'button';
  allButton.hidden = true;
  allButton.addEventListener('click', () => viewAll());
  map.addControl(locateControl(() => map.flyTo({ center: [you.lng, you.lat], zoom: 14, offset: clearCentre() }), allButton), 'top-right');
  // The map credit folds into its (i) button after a few seconds, so it does not cover markers.
  map.once('load', () => setTimeout(() => {
    const credit = document.querySelector('.maplibregl-ctrl-attrib');
    credit?.classList.remove('maplibregl-compact-show');
    credit?.removeAttribute('open');
  }, 5000));
  map.once('error',() => showMessage('Part of the map could not load. Check your connection.'));

  const youDot = element('div', 'you');
  youDot.title = you.name;
  const youMarker = new maplibregl.Marker({ element: youDot }).setLngLat(home).addTo(map);

  let results = [];          // doctors of the chosen speciality
  let outside = [];          // clinics beyond the ETA or distance filter
  let reach = null;          // how far that filter goes
  let chosen = null;         // the highlighted doctor
  let pins = new Map();      // clinic id -> marker
  const clusters = new Map();
  let onScreen = new Map();

  // Highlighted clinics are always shown on their own, never inside a cluster.
  const chosenIds = () => new Set(chosen ? chosen.places.map(p => p.clinic.id) : []);
  let comparing = false;
  const ticked = new Set();  // ids of the doctors ticked in compare mode
  // The doctors on the map: everyone, or only the ticked ones once there are any.
  const mapped = () => ticked.size ? results.filter(d => ticked.has(d.id)) : results;
  // Ticked doctors are also never clustered, so they can be compared one by one.
  const soloIds = () => ticked.size
    ? new Set(mapped().flatMap(d => d.places.map(p => p.clinic.id)))
    : chosenIds();
  const clustered = () => {
    const solo = soloIds();
    return mapped().flatMap(d => d.places.map(p => p.clinic)).filter(c => !solo.has(c.id));
  };

  let destination = null;    // while a route is shown, only this clinic's marker is on the map

  function redraw() {
    if (!SOURCES.every(name => map.getSource(name) && map.isSourceLoaded(name))) return;
    const next = new Map();
    const highlighted = destination ? new Set([destination]) : soloIds();
    const drawn = destination ? [] : SOURCES.flatMap(source => map.querySourceFeatures(source).map(feature => ({ source, feature })));
    for (const { source, feature } of drawn) {
      const { cluster, point_count: count, id } = feature.properties;
      if (cluster) {
        const key = `cluster-${source}-${count}-${feature.geometry.coordinates.map(n => n.toFixed(4))}`;
        if (!clusters.has(key)) clusters.set(key, clusterMarker(map, feature, source));
        clusters.get(key).clusterId = feature.properties.cluster_id;   // ids change when the doctors do
        next.set(key, clusters.get(key));
      } else if (pins.has(id) && !highlighted.has(id)) {
        next.set(id, pins.get(id));
      }
    }
    for (const id of highlighted) next.set(id, pins.get(id));
    for (const [key, marker] of onScreen) if (next.get(key) !== marker) marker.remove();
    for (const [key, marker] of next) if (onScreen.get(key) !== marker) marker.addTo(map);
    onScreen = next;
  }

  function highlight() {
    const ids = chosenIds();
    for (const [id, pin] of pins) pin.getElement().classList.toggle('selected', ids.has(id));
    for (const card of $('list').children) card.classList.toggle('selected', !!chosen && card.dataset.id === chosen.id);
    map.getSource('clinics')?.setData(pointsOf(clustered()));
    map.getSource('outside')?.setData(pointsOf(ticked.size ? [] : outside.map(o => o.place.clinic)));
    map.triggerRepaint();
    offerAll();
  }

  // "All doctors" appears once the map has moved off the full set of options.
  let away = false;
  const offerAll = () => { allButton.hidden = !(away || chosen || destination); };
  for (const type of ['dragstart', 'zoomstart']) {
    map.on(type, () => {
      away = true;
      offerAll();
    });
  }

  // Pointing at a card lights up that doctor's markers, or the cluster they are inside.
  let hovered = null;
  function hoverCard(doctor) {
    hovered = doctor;
    const ids = new Set(doctor ? doctor.places.map(p => p.clinic.id) : []);
    for (const [id, pin] of pins) pin.getElement().classList.toggle('hovered', ids.has(id));
    for (const [key, marker] of onScreen) {
      if (!key.startsWith('cluster-clinics-')) continue;
      marker.getElement().classList.remove('hovered');
      if (!doctor) continue;
      map.getSource('clinics').getClusterLeaves(marker.clusterId, 100, 0).then(leaves => {
        if (hovered === doctor) marker.getElement().classList.toggle('hovered', leaves.some(l => ids.has(l.properties.id)));
      }).catch(() => {});   // the cluster has just been replaced
    }
  }

  const markDestination = id => {
    destination = id;
    if (map.getLayer('reach-area')) map.setPaintProperty('reach-area', 'fill-opacity', id ? 0 : 0.1);   // keep the route easy to read
    map.triggerRepaint();
    offerAll();
  };
  const route = createRoute(map, () => markDestination(null));
  let focus = null;          // the clinic last tapped; tapping its marker again draws the route
  let hinted = false;

  function dropRoute() {
    focus = null;
    route.clear();
  }

  // Leave the route and frame every nearby option again.
  function viewAll() {
    dropRoute();
    chosen = null;
    highlight();
    $('list').scrollTop = 0;
    if (isPhone()) setSheet('peek');
    requestAnimationFrame(fitNearby);
  }

  async function showRoute(doctor, clinic) {
    if (isPhone()) setSheet('peek');
    markDestination(clinic.id);
    const place = doctor.places.find(p => p.clinic.id === clinic.id);
    const trip = await route.show(you, clinic, place.trip);
    if (!trip) return;
    place.trip = trip;       // the card now shows the same figures as the route
    $('list').querySelector(`[data-id="${doctor.id}"]`)?.showClinic(clinic.id);
  }

  // With a clinic (an address tab) the map goes there; otherwise it shows all of them.
  function selectFromCard(doctor, clinic) {
    if (!mapped().includes(doctor)) return;      // not ticked, so not on the map
    dropRoute();
    focus = clinic?.id ?? (doctor.places.length === 1 ? doctor.places[0].clinic.id : null);
    chosen = doctor;
    highlight();
    if (isPhone()) setSheet('half');
    requestAnimationFrame(() => {
      if (clinic) map.easeTo({ center: [clinic.lng, clinic.lat], zoom: 15.2, offset: clearCentre() });
      else fitClinics(map, doctor.places.map(p => p.clinic), 15.5);
    });
  }

  function selectFromMarker(doctor, clinic) {
    if (focus === clinic.id) return showRoute(doctor, clinic);
    dropRoute();
    focus = clinic.id;
    if (!hinted) {
      hinted = true;
      showMessage('Tap the marker again to see the route.', 4);
    }
    chosen = doctor;
    highlight();
    if (isPhone()) setSheet('half');
    requestAnimationFrame(() => {
      const card = $('list').querySelector(`[data-id="${doctor.id}"]`);
      card.showClinic(clinic.id);
      $('list').scrollTo({ top: card.offsetTop - $('list').offsetTop, behavior: 'smooth' });
      if (map.getZoom() < WIDE_MARKER_ZOOM) map.easeTo({ center: [clinic.lng, clinic.lat], zoom: 15.2, offset: clearCentre() });
    });
  }

  function writeHeading() {
    const total = `${results.length} ${results.length === 1 ? 'doctor' : 'doctors'}`;
    $('count').textContent = ticked.size ? `${ticked.size} of ${total}` : total;
    $('note').textContent = !comparing ? 'Travel times are by auto, in typical traffic'
      : ticked.size ? 'Only ticked doctors are on the map' : 'Tick doctors to compare them on the map';
    $('compare').textContent = comparing ? 'Done' : 'Compare';
    $('compare').disabled = !comparing && results.length < 2;
    $('list').classList.toggle('comparing', comparing);
  }

  function tickDoctor(doctor, on) {
    if (on) ticked.add(doctor.id);
    else ticked.delete(doctor.id);
    dropRoute();
    chosen = null;
    writeHeading();
    highlight();
    fitNearby();
  }

  $('compare').addEventListener('click', () => {
    comparing = !comparing;
    ticked.clear();
    for (const tick of $('list').querySelectorAll('.tick')) tick.checked = false;
    writeHeading();
    viewAll();
    if (comparing && isPhone()) setSheet('half');
  });

  function show() {
    if (!map.getSource('clinics')) return;
    hoverCard(null);
    hidePeek();
    dropRoute();
    chosen = null;
    ({ found: results, outside, reach } = findDoctors(doctors, clinics, you, $('speciality').value, filters.current()));
    drawReach();
    for (const marker of onScreen.values()) marker.remove();
    onScreen = new Map();
    pins = new Map();
    const shown = [...results.flatMap(doctor => doctor.places.map(place => ({ doctor, place }))), ...outside];
    for (const { doctor, place } of shown) {
      const beyond = !results.includes(doctor) || !doctor.places.includes(place);
      const button = markerButton(place.clinic, doctor, place.slot, beyond ? 'outside' : place.later ? 'later' : '');
      button.addEventListener('click', event => {
        event.stopPropagation();
        hidePeek();
        if (beyond) showMessage(`Outside "${reach.label}": ${place.clinic.name} is ${place.trip.km.toFixed(1)} km away, about ${place.trip.minutes} min.`, 4);
        else selectFromMarker(doctor, place.clinic);
      });
      button.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') showPeek(button, doctor, place); });
      button.addEventListener('pointerleave', hidePeek);
      pins.set(place.clinic.id, new maplibregl.Marker({ element: button, anchor: 'top-left', offset: MARKER_TIP })
        .setLngLat([place.clinic.lng, place.clinic.lat]));
    }
    // Ticks survive a filter change for doctors who are still listed.
    for (const id of ticked) if (!results.some(d => d.id === id)) ticked.delete(id);
    $('list').replaceChildren(...results.map(d => {
      const card = cardFor(d, clinic => selectFromCard(d, clinic), on => tickDoctor(d, on));
      card.querySelector('.tick').checked = ticked.has(d.id);
      card.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') hoverCard(d); });
      card.addEventListener('pointerleave', () => hoverCard(null));
      return card;
    }));
    if (!results.length) {
      const empty = element('div', 'empty', `No doctors near ${you.name} match. Try a popular area or clear the filters.`);
      const clear = element('button', 'btn', 'Clear filters');
      clear.type = 'button';
      clear.addEventListener('click', event => {
        event.stopPropagation();
        filters.clear();
      });
      empty.append(clear);
      $('list').append(empty);
      if (isPhone()) setSheet('half');
    }
    $('list').scrollTop = 0;
    writeHeading();
    highlight();
    fitNearby();
  }

  // The circle the ETA or distance filter reaches, with its label at the top.
  const reachLabel = new maplibregl.Marker({ element: element('div', 'reach-label') });
  function drawReach() {
    reachLabel.remove();
    const points = reach ? circlePoints(you, reach.radius) : [];
    map.getSource('reach').setData(reach
      ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [points] } }
      : { type: 'FeatureCollection', features: [] });
    if (!reach) return;
    reachLabel.getElement().textContent = reach.label;
    reachLabel.setLngLat(points[0]).addTo(map);
  }

  // Frame the chosen location and the nearby clinics, or the whole circle when there is one.
  function fitNearby() {
    if (reach && !ticked.size && (outside.length || reach.radius < 14)) {
      const bounds = new maplibregl.LngLatBounds();
      for (const point of circlePoints(you, reach.radius)) bounds.extend(point);
      map.fitBounds(bounds, { padding: mapPadding() });
      away = false;
      offerAll();
      return;
    }
    // Ticked doctors are framed with all their clinics, however far.
    const near = mapped().flatMap(d => d.places).filter(p => ticked.size || reach || p.trip.km <= NEARBY_KM).map(p => p.clinic);
    if (near.length) fitClinics(map, [...near, you], 14.5);
    else map.easeTo({ center: [you.lng, you.lat], zoom: 13.6, offset: clearCentre() });
    away = false;
    offerAll();
  }

  map.once('style.load', () => {
    map.addSource('reach', { type: 'geojson', data: pointsOf([]) });
    map.addLayer({ id: 'reach-area', type: 'fill', source: 'reach', paint: { 'fill-color': '#434ea2', 'fill-opacity': 0.1 } });
    map.addLayer({ id: 'reach-edge', type: 'line', source: 'reach', paint: { 'line-color': '#434ea2', 'line-width': 1 } });
    for (const name of SOURCES) {
      map.addSource(name, { type: 'geojson', cluster: true, clusterRadius: 44, clusterMaxZoom: 13, data: pointsOf([]) });
      // An invisible layer, so that MapLibre loads the source.
      map.addLayer({ id: `${name}-hidden`, type: 'circle', source: name, paint: { 'circle-opacity': 0, 'circle-radius': 1 } });
    }
    map.on('render', redraw);
    show();
  });
  const filters = createFilters(show);

  map.on('movestart', hidePeek);
  const sizeMarkers = () => $('map').classList.toggle('zoomed-in', map.getZoom() >= WIDE_MARKER_ZOOM);
  map.on('zoom', sizeMarkers);
  map.on('click', () => {
    if (!chosen) return;
    dropRoute();
    chosen = null;
    highlight();
  });
  $('speciality').addEventListener('change', show);

  setUpSheet();
  $('collapse').addEventListener('click', () => setCollapsed(!document.querySelector('.app').classList.contains('collapsed')));
  setUpViewSwitch(map, () => {
    filters.close();
    dropRoute();
    fitNearby();
  });
  setUpLocation([[$('place'), $('places')]], place => {
    you = place;
    youDot.title = place.name;
    youMarker.setLngLat([place.lng, place.lat]);
    filters.close();
    show();
  }, showMessage);
}

function locateControl(onClick, beside) {
  const box = element('div', 'maplibregl-ctrl locate-row');
  const group = element('div', 'maplibregl-ctrl-group');
  const button = element('button', 'locate');
  button.innerHTML = TARGET_ICON;
  button.type = 'button';
  button.title = 'Back to me';
  button.setAttribute('aria-label', 'Back to me');
  button.addEventListener('click', onClick);
  group.append(button);
  box.append(beside, group);
  return { onAdd: () => box, onRemove: () => box.remove() };
}

// Web only: folds the left panel away so the map fills the window.
function setCollapsed(on) {
  document.querySelector('.app').classList.toggle('collapsed', on);
  const label = on ? 'Show the side panel' : 'Hide the side panel';
  $('collapse').title = label;
  $('collapse').setAttribute('aria-label', label);
  $('collapse').setAttribute('aria-expanded', String(!on));
}

// On a computer the mobile view is a phone of fixed shape, shrunk to fit a short window.
function fitPhone() {
  document.body.style.setProperty('--fit', Math.min(1, (window.innerHeight - 24) / 844));
}
fitPhone();
window.addEventListener('resize', fitPhone);

// How much the app is shrunk just now, to turn screen distances into the app's own.
function appScale() {
  const app = document.querySelector('.app');
  return app.getBoundingClientRect().width / app.offsetWidth;
}

// The mobile pull-up list has three heights.
const SHEET = { peek: '150px', half: '52%', full: '86%' };
let sheetSize = 'peek';

function setSheet(size) {
  sheetSize = size;
  $('panel').style.setProperty('--sheet', SHEET[size]);
  $('panel').dataset.size = size;
}

function setUpSheet() {
  const handle = $('handle');
  let startY = null;
  let startHeight = 0;
  let dragged = false;
  handle.addEventListener('pointerdown', event => {
    startY = event.clientY;
    startHeight = $('panel').offsetHeight;
    dragged = false;
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (startY === null || Math.abs(event.clientY - startY) < 6 && !dragged) return;
    dragged = true;
    $('panel').style.setProperty('--sheet', `${Math.max(100, startHeight + (startY - event.clientY) / appScale())}px`);
  });
  handle.addEventListener('pointerup', () => {
    startY = null;
    if (!dragged) return;
    const share = $('panel').offsetHeight / document.querySelector('.app').offsetHeight;
    setSheet(share < 0.33 ? 'peek' : share < 0.68 ? 'half' : 'full');
  });
  // A tap (or Enter) steps through the three heights.
  handle.addEventListener('click', () => {
    if (!dragged) setSheet({ peek: 'half', half: 'full', full: 'peek' }[sheetSize]);
    dragged = false;
  });
  setSheet('peek');
}

function setUpViewSwitch(map, refit) {
  const buttons = document.querySelectorAll('.view-switch button');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      document.body.className = button.dataset.view;
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
      map.resize();
      refit();
    });
  }
}

start().catch(error => {
  console.error(error);
  showMessage('Something went wrong while loading. Please reload the page.');
});
