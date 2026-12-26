// Results screen: doctor list beside (or under) the map, linked both ways.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const CARD_ZOOM = 13;         // from here on every marker is a card; before it, every marker is a thumb
const CLOSE_ZOOM = 14.8;      // a tap on a marker zooms in to at least this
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
      const inWindow = window && nextSlot(p, now, window);
      const slot = inWindow || nextSlot(p, now);
      const match = (!window || !!inWindow) && FEES[filters.fee](p.fee);
      const open = !!slot && (!!window || slot.offset === 0);   // free today, or in the chosen time
      return { clinic, fee: p.fee, slot, trip, match, open };
    }).filter(p => p.match);
    const places = matching.filter(p => !reach || p.trip.km < reach.km);
    for (const place of matching) if (!places.includes(place)) outside.push({ doctor, place });
    if (!places.some(p => reach || p.trip.km <= NEARBY_KM)) continue;
    // The clinic that earned the doctor this place in the list comes first.
    const first = { nearest: p => p.trip.km, fee: p => p.fee }[filters.sort] ?? (p => p.slot?.order ?? 1e9);
    places.sort((a, b) => first(a) - first(b));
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

// While the mouse is on a marker, its card grows to show the doctor, clinic, distance and fee.
function growCard(button, doctor, place) {
  const area = $('map').getBoundingClientRect();
  const box = button.getBoundingClientRect();
  const scale = appScale();
  const left = (box.left - area.left) / scale;
  const top = (box.top - area.top) / scale - growthOf(doctor);
  const highest = $('filters').offsetHeight + 6;
  const flip = button.classList.contains('flip');
  const shift = width => {
    const home = flip ? 37 - width : 0;
    const x = Math.min(home, area.width / scale - 8 - left - width);
    button.grown = { x, flip, moved: x !== home, y: Math.max(0, highest - top), width, growth: growthOf(doctor) };
    return button.grown;
  };
  shrinkCard();
  button.firstElementChild.insertAdjacentHTML('beforeend', fullCardSvg(doctor, place, shift));
  button.classList.add('grown');
}

function shrinkCard() {
  const button = document.querySelector('.mk.grown');
  button?.classList.remove('grown');
  button?.querySelector('.mk-full').remove();
}

// Where a marker's box is on the map, from the point it marks. Tips are left out.
function markerBox(key, marker, point) {
  const node = marker.getElement();
  const { classList } = node;
  const scale = classList.contains('grown') ? 1 : classList.contains('hovered') ? 1.14 : classList.contains('selected') ? 1.08 : 1;   // as in styles.css
  const box = (left, top, width, height) => ({ l: point.x + left * scale, t: point.y + top * scale, r: point.x + (left + width) * scale, b: point.y + (top + height) * scale });
  if (key.startsWith('cluster-')) return { l: point.x - node.offsetWidth / 2, t: point.y - 23, r: point.x + node.offsetWidth / 2, b: point.y + 23 };
  if (node.classList.contains('grown')) return box(node.grown.x - 18, node.grown.y - 59 - node.grown.growth, node.grown.width, 50 + node.grown.growth);
  if (!node.classList.contains('open')) return box(-14, -40, 34, 40);
  const [width, top, height] = isPhone() ? [node.pillWidth, -36, 28] : [node.cardWidth, -59, 50];
  return box(node.classList.contains('flip') ? 19 - width : -18, top, width, height);
}

// The ways a line can join two cards, best first, each as a list of points. One rounded corner at most,
// or a small step where nothing else fits. An empty list: the cards touch.
// "room": the shortest arm beside a rounded corner; close together the arms may be shorter.
function linkWays(one, two, room = 26) {
  const midX = box => (box.l + box.r) / 2;
  const midY = box => (box.t + box.b) / 2;
  const [up, low] = midY(one) <= midY(two) ? [one, two] : [two, one];
  const right = midX(low) >= midX(up);
  const side = right ? up.r : up.l;
  const near = right ? low.l : low.r;      // the side of the lower card that faces the upper one
  const beyond = (x, from) => right ? x - from : from - x;
  const spread = (from, to) => [0.5, 0.25, 0.75].map(share => from + (to - from) * share);
  const ways = [];
  // Out of the side of the upper card, then down into the top of the lower one.
  if (low.t - midY(up) >= room) {
    for (const x of [...spread(low.l, low.r), side + (right ? room : -room)]) {
      if (beyond(x, side) >= room && x > low.l + 8 && x < low.r - 8) ways.push([[side, midY(up)], [x, midY(up)], [x, low.t]]);
    }
  }
  // Down from the upper card, then into the side of the lower one.
  if (midY(low) - up.b >= room) {
    for (const x of spread(up.l, up.r)) {
      if (beyond(near, x) >= room) ways.push([[x, up.b], [x, midY(low)], [near, midY(low)]]);
    }
  }
  // Above each other, or side by side: straight across the part they share.
  const [left, end] = [Math.max(up.l, low.l), Math.min(up.r, low.r)];
  const [top, foot] = [Math.max(up.t, low.t), Math.min(up.b, low.b)];
  if (end > left && low.t > up.b) {
    const x = end - left < 16 ? (left + end) / 2 : Math.min(Math.max(midX(low), left + 8), end - 8);
    ways.push([[x, up.b], [x, low.t]]);
  }
  if (foot - top >= 6 && end < left) ways.push([[side, (top + foot) / 2], [near, (top + foot) / 2]]);
  if (!ways.length && room > 14) return linkWays(one, two, 14);
  if (!ways.length && left - end >= 24) {
    for (const x of spread(side, near)) ways.push([[side, midY(up)], [x, midY(up)], [x, midY(low)], [near, midY(low)]]);
  }
  return ways;
}

// How many of these boxes a line runs through, counting a little space around each.
function crossings(points, boxes) {
  return boxes.filter(box => points.slice(1).some(([x, y], i) => {
    const [fromX, fromY] = points[i];
    return Math.max(x, fromX) > box.l - 4 && Math.min(x, fromX) < box.r + 4
      && Math.max(y, fromY) > box.t - 4 && Math.min(y, fromY) < box.b + 4;
  })).length;
}

// The first way that runs through the fewest other markers.
function linkBetween(one, two, others) {
  const ways = linkWays(one, two).map(points => ({ points, hits: crossings(points, others) }));
  return ways.sort((a, b) => a.hits - b.hits)[0]?.points ?? [];
}

// Draws a line through these points, with its corners rounded.
function roundedPath(points, radius = 16) {
  const text = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const towards = (p, q, d) => {
    const share = d / (apart(p, q) || 1);
    return [p[0] + (q[0] - p[0]) * share, p[1] + (q[1] - p[1]) * share];
  };
  return points.map((point, i) => {
    if (!i) return `M${text(point)}`;
    if (i === points.length - 1) return `L${text(point)}`;
    const r = Math.min(radius, apart(points[i - 1], point) / 2, apart(point, points[i + 1]) / 2);
    return `L${text(towards(point, points[i - 1], r))}Q${text(point)} ${text(towards(point, points[i + 1], r))}`;
  }).join('');
}

// How much doctors are recommended, on list cards and the mobile doctor card.
function scoreRow(doctor) {
  const row = element('div', 'score-row');
  const percent = element('span', 'percent');
  percent.innerHTML = THUMB;
  percent.append(`${doctor.recommend}%`);
  row.append(percent, element('span', 'patients', `(${doctor.stories} patients)`));
  return row;
}
function feeLine(fee) {
  const line = element('div', 'fee');
  line.append(element('b', '', `₹${fee}`), ' Consultation fee');
  return line;
}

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
  const when = element('div');         // the next free time, beside the booking button

  let current = 0;
  function showPlace(index) {
    const place = doctor.places[index];
    const slot = place.slot;
    block.replaceChildren(
      element('div', 'clinic', place.clinic.name),
      element('div', 'muted', `${place.clinic.area} · ${place.trip.km.toFixed(1)} km · about ${place.trip.minutes} min`),
      feeLine(place.fee)
    );
    when.className = place.open ? 'next today' : 'next';
    when.replaceChildren(...(slot ? [element('small', '', 'Next available '), `${longDay(slot)}, ${slot.time.replace(' ', '\u00a0')}`] : ['No slots this week']));
    [...tabs.children].forEach((tab, i) => tab.setAttribute('aria-selected', String(i === index)));
    if (index === current) return;
    // The underline slides over from the last tab, and the details fade in.
    const [from, to] = [tabs.children[current], tabs.children[index]];
    current = index;
    if (!calm.matches && to.offsetWidth) {
      to.animate([{ transform: `translateX(${from.offsetLeft - to.offsetLeft}px) scaleX(${from.offsetWidth / to.offsetWidth})` }, { transform: 'none' }],
        { pseudoElement: '::after', duration: 200, easing: EASE_OUT });
    }
    fadeIn(block);
    fadeIn(when);
  }

  if (several) {
    doctor.places.forEach((place, index) => {
      const tab = element('button', 'address', place.slot?.offset === 0 ? place.slot.time + ' today' : shortTime(place.slot));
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

  who.append(scoreRow(doctor));        // under the speciality line

  const actions = element('div', 'card-actions');
  const profile = element('button', 'btn secondary', 'View profile');
  const book = element('button', 'btn', 'Book Clinic Visit');
  profile.type = book.type = 'button';
  const fee = element('small', 'web-only', 'No Booking Fee');   // as on Practo's website
  book.append(fee);
  actions.append(when, profile, book);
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

// A new list: the first four cards fade up, one just after the other.
function bringInCards() {
  [0, 30, 65, 105].forEach((delay, i) => {
    const start = calm.matches ? { opacity: 0 } : { opacity: 0, transform: 'translateY(6px)' };
    $('list').children[i]?.animate([start, {}], { duration: 180, delay, easing: EASE_OUT, fill: 'backwards' });
  });
}

// Room to leave around markers so the sheet and buttons do not cover them.
function mapPadding() {
  if (!isPhone()) {
    const side = document.querySelector('.app').classList.contains('collapsed') ? 0 : $('panel').offsetWidth;   // the map runs under the panel
    return { top: 145, bottom: 50, left: side + 80, right: 140 };
  }
  const card = $('doctor-sheet');
  const sheet = Math.min(card.hidden ? $('panel').offsetHeight : card.offsetHeight, $('map').offsetHeight * 0.62);
  return { top: 128, bottom: sheet + 50, left: 70, right: 60 };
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
  const { point_count: count, today } = feature.properties;
  const button = clusterButton(count, today, source);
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

// "today" (0 or 1) is added up for each cluster.
const pointsOf = places => ({
  type: 'FeatureCollection',
  features: places.map(({ clinic: c, slot }) => ({ type: 'Feature', properties: { id: c.id, today: slot?.offset === 0 ? 1 : 0 }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } }))
});

async function start() {
  if (!window.maplibregl) {
    showMessage('The map could not load. Check your internet connection and reload.');
    return;
  }
  // Marker cards are sized to their text, so the typeface has to be ready (but not waited for long).
  const fonts = Promise.all(['13px Lato', '700 13px Lato'].map(font => document.fonts.load(font))).catch(() => {});
  await Promise.race([fonts, new Promise(resolve => setTimeout(resolve, 2000))]);
  const response = await fetch('data/doctors.json');
  if (!response.ok) throw new Error(`Doctor data: ${response.status}`);
  const { you: start, clinics, doctors } = await response.json();
  let you = start;           // the chosen location; distances are measured from here
  const home = [you.lng, you.lat];

  const map = new maplibregl.Map({ container: 'map', style: STYLE_URL, center: home, zoom: 13.6, attributionControl: false });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '<a href="https://routing.openstreetmap.de/">Routes: FOSSGIS</a>' }), 'top-left');
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  // The + and - buttons zoom around the middle of the clear area, not the part under the panel or list.
  for (const name of ['zoomIn', 'zoomOut']) {
    const plain = map[name].bind(map);
    map[name] = (options, data) => {
      const box = map.getContainer();
      const [x, y] = clearCentre();
      return plain({ ...options, around: map.unproject([box.clientWidth / 2 + x, box.clientHeight / 2 + y]) }, data);
    };
  }
  const allButton = $('all-doctors');
  allButton.addEventListener('click', () => viewAll());
  map.addControl(locateControl(() => map.flyTo({ center: [you.lng, you.lat], zoom: 14, offset: clearCentre() })), 'top-right');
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
    return mapped().flatMap(d => d.places).filter(p => !solo.has(p.clinic.id));
  };

  let destination = null;    // while a route is shown, only this clinic's marker is on the map

  const leftAt = new Map();  // when each marker last left the map
  // Adds new markers with a small animation, each from the nearest cluster that has just split.
  function addMarkers(added, split) {
    const origins = split.map(marker => map.project(marker.getLngLat()));
    for (const [key, marker] of added) {
      marker.addTo(map);
      if (performance.now() - (leftAt.get(key) ?? -Infinity) < 250) continue;   // only flickered while tiles changed
      const at = map.project(marker.getLngLat());
      const near = origins.map(o => ({ x: o.x - at.x, y: o.y - at.y })).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0];
      animateIn(marker, near && Math.hypot(near.x, near.y) < 180 ? near : null);
    }
  }

  // All markers have the same format: thumbs when zoomed out, cards from CARD_ZOOM on.
  let layout = '';
  function openCards(changed) {
    const zoom = map.getZoom();
    const key = `${zoom.toFixed(2)} ${destination} ${isPhone()} ${[...ticked]}`;
    if (!changed && key === layout) return;
    layout = key;
    const open = zoom >= CARD_ZOOM || !!destination || ticked.size > 0;      // with a route there is only one marker
    for (const pin of pins.values()) pin.getElement().classList.toggle('open', open);
    if (open) chooseSides();
  }

  // A card normally sits to the right of its tip. Where two would overlap, one moves to the left.
  function chooseSides() {
    const meet = (p, q, tip) => p.l < q.r && q.l < p.r && p.t < q.b + tip && q.t < p.b + tip;
    const you = map.project(youMarker.getLngLat());
    const youBox = { l: you.x - 12, r: you.x + 12, t: you.y - 12, b: you.y + 12 };
    const shown = destination ? [destination] : ticked.size ? [...soloIds()] : [...pins.keys()];
    const cards = shown.map(id => {
      const marker = pins.get(id);
      const node = marker.getElement();
      const at = map.project(marker.getLngLat());
      const [width, height] = isPhone() ? [node.pillWidth, 36] : [node.cardWidth, 59];
      const side = left => ({ l: at.x + left, r: at.x + left + width, t: at.y - height, b: at.y - 9 });
      return { node, sides: [side(-18), side(19 - width)], side: node.classList.contains('flip') ? 1 : 0 };
    });
    const box = card => card.sides[card.side];
    // Overlapping cards count most, then a card over another's tip or over the user's own spot.
    const clash = (p, q) => meet(box(p), box(q), 0) ? 1 : meet(box(p), box(q), 9) ? 0.3 : 0;
    const cost = () => cards.reduce((sum, p, i) => sum + (meet(box(p), youBox, 0) ? 0.5 : 0)
      + cards.slice(i + 1).reduce((s, q) => s + clash(p, q), 0), 0);
    const flip = group => group.forEach(card => { card.side = 1 - card.side; });
    let now = cost();
    for (let round = 0; now && round < 20; round += 1) {
      const pairs = cards.flatMap((p, i) => cards.slice(i + 1).filter(q => clash(p, q)).map(q => [p, q]));
      const tries = [...cards.map(card => [card]), ...pairs].map(group => {
        flip(group);
        const then = cost();
        flip(group);
        return { group, then };
      }).sort((p, q) => p.then - q.then);
      if (!tries.length || tries[0].then >= now) break;
      flip(tries[0].group);
      now = tries[0].then;
    }
    for (const card of cards) card.node.classList.toggle('flip', card.side === 1);
  }
  function redraw() {
    if (!SOURCES.every(name => map.getSource(name) && map.isSourceLoaded(name))) return;
    const next = new Map();
    const highlighted = destination ? new Set([destination]) : soloIds();
    const drawn = destination ? [] : SOURCES.flatMap(source => map.querySourceFeatures(source).map(feature => ({ source, feature })));
    for (const { source, feature } of drawn) {
      const { cluster, point_count: count, today, id } = feature.properties;
      if (cluster) {
        const key = `cluster-${source}-${count}-${today}-${feature.geometry.coordinates.map(n => n.toFixed(4))}`;
        if (!clusters.has(key)) clusters.set(key, clusterMarker(map, feature, source));
        const group = clusters.get(key);
        group.clusterId = feature.properties.cluster_id;   // ids change when the doctors do
        next.set(key, group);
        if (!onScreen.has(key)) {
          group.ids = new Set();     // the clinics inside it
          map.getSource(source).getClusterLeaves(group.clusterId, 100, 0).then(leaves => {
            group.ids = new Set(leaves.map(leaf => leaf.properties.id));
            drawLinks();
          }).catch(() => {});        // the cluster has just been replaced
        }
      } else if (pins.has(id) && !highlighted.has(id)) {
        next.set(id, pins.get(id));
      }
    }
    for (const id of highlighted) next.set(id, pins.get(id));
    const split = [];
    for (const [key, marker] of onScreen) {
      if (next.get(key) === marker) continue;
      if (key.startsWith('cluster-')) split.push(marker);
      leftAt.set(key, performance.now());
      if (key === pointed) leaveMarker();      // a removed marker never hears the mouse leave
      marker.remove();
    }
    const added = [...next].filter(([key, marker]) => onScreen.get(key) !== marker);
    const changed = added.length > 0 || next.size !== onScreen.size;
    addMarkers(added, split);
    onScreen = next;
    openCards(changed);
    drawLinks();
  }

  // One marker at a time stands out: the clinic pointed at or chosen. The doctor's other clinics only get a glow.
  function markPins() {
    const mine = chosenIds();
    const under = new Set(hovered?.places.map(p => p.clinic.id));
    for (const [id, pin] of pins) {
      const selected = mine.has(id) && (!focus || focus === id);
      const marks = pin.getElement().classList;
      marks.toggle('selected', selected);
      marks.toggle('hovered', !pointed && under.has(id));
      marks.toggle('sibling', !selected && (mine.has(id) || !!pointed && pointed !== id && under.has(id)));
    }
  }

  function highlight() {
    markPins();
    for (const card of $('list').children) card.classList.toggle('selected', !!chosen && card.dataset.id === chosen.id);
    map.getSource('clinics')?.setData(pointsOf(clustered()));
    map.getSource('outside')?.setData(pointsOf(ticked.size ? [] : outside.map(o => o.place)));
    map.triggerRepaint();
    offerAll();
  }

  // "Show all doctors" appears once the map has moved off the full set of options.
  let away = false;
  const offerAll = () => {
    const count = mapped().length;
    allButton.hidden = !count || !(away || chosen || destination);
    allButton.textContent = ticked.size ? 'Show ticked doctors' : count === 1 ? 'Show the doctor' : `Show all ${count} doctors`;
  };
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
    markPins();
    for (const marker of onScreen.values()) {
      if (marker.ids) marker.getElement().classList.toggle('hovered', [...marker.ids].some(id => ids.has(id)));
    }
    drawLinks();
  }

  // The list or route card already describes the chosen clinic, so its marker does not grow.
  let pointed = null;        // the clinic whose marker the mouse is on
  function leaveMarker() {
    pointed = null;
    shrinkCard();
    hoverCard(null);
  }
  function pointAt(button, doctor, place, beyond) {
    if (isPhone()) return;   // mobile has the doctor card instead
    pointed = place.clinic.id;
    if (!beyond) hoverCard(doctor);
    if (focus !== place.clinic.id && destination !== place.clinic.id) {
      growCard(button, doctor, place);
      drawLinks();
    }
  }

  // A thin dashed line joins the cards of one doctor's clinics. It runs from card edge to card edge,
  // not between the places themselves, so that it does not look like a route.
  const links = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  links.setAttribute('class', 'links');
  links.innerHTML = '<path/>';
  map.getCanvasContainer().insertBefore(links, map.getCanvas().nextSibling);
  let linked = '';
  function drawLinks() {
    const active = destination ? null : hovered ?? chosen;
    const ids = new Set(active?.places.map(p => p.clinic.id));
    const spotlight = !!active && !ticked.size && !!(pointed || chosen);
    const boxes = [];
    const others = [];       // everything the line should go around
    for (const [key, marker] of onScreen) {
      const mine = ids.has(key) || [...marker.ids ?? []].some(id => ids.has(id));
      marker.getElement().classList.toggle('faded', spotlight && !mine);
      if (active) (mine ? boxes : others).push(markerBox(key, marker, map.project(marker.getLngLat())));
    }
    let path = '';
    const mine = [...boxes];
    let at = boxes.sort((a, b) => a.t - b.t).shift();
    while (boxes.length) {      // always on to the nearest card
      const gap = box => Math.hypot(Math.max(0, box.l - at.r, at.l - box.r), Math.max(0, box.t - at.b, at.t - box.b));
      const next = boxes.sort((a, b) => gap(a) - gap(b)).shift();
      path += roundedPath(linkBetween(at, next, [...others, ...mine.filter(box => box !== at && box !== next)]));
      at = next;
    }
    if (path !== linked) links.firstElementChild.setAttribute('d', path);
    linked = path;
  }
  const markDestination = id => {
    destination = id;
    if (map.getLayer('reach-area')) map.setPaintProperty('reach-area', 'fill-opacity', id ? 0 : 0.1);   // keep the route easy to read
    map.triggerRepaint();
    offerAll();
  };
  const route = createRoute(map, () => {
    markDestination(null);
    if (isPhone() && chosen && focus) sheet.open(chosen, focus);   // the route was closed: back to the doctor
  });
  const sheet = createDoctorSheet({
    onClinic: clinic => {
      focus = clinic.id;
      highlight();
      sheet.open(chosen, focus);
      bringIntoView([clinic]);
    },
    onRoute: clinic => showRoute(chosen, clinic),
    onClose: () => {
      dropRoute();
      chosen = null;
      highlight();
    }
  });
  let focus = null;          // the clinic last tapped; tapping its marker again draws the route
  let hinted = false;

  function dropRoute() {
    focus = null;
    sheet.close();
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

  // Moves the map only if one of these clinics is out of sight.
  function bringIntoView(clinics) {
    const { top, bottom, left, right } = mapPadding();
    const { clientWidth, clientHeight } = map.getContainer();
    const seen = clinics.every(clinic => {
      const { x, y } = map.project([clinic.lng, clinic.lat]);
      return x > left / 2 && x < clientWidth - right && y > top && y < clientHeight - bottom;
    });
    if (!seen) fitClinics(map, clinics, Math.max(map.getZoom(), CARD_ZOOM + 0.3));
  }

  // On mobile, a tap on a marker or a list card opens the doctor card; the map stays in view.
  function selectOnPhone(doctor, clinic) {
    dropRoute();
    focus = clinic.id;
    chosen = doctor;
    highlight();
    setSheet('peek');
    sheet.open(doctor, focus);
    requestAnimationFrame(() => bringIntoView(doctor.places.map(p => p.clinic)));
  }

  async function showRoute(doctor, clinic) {
    if (isPhone()) setSheet('peek');
    sheet.close();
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
    if (isPhone()) {
      const soonest = [...doctor.places].sort((a, b) => (a.slot?.order ?? Infinity) - (b.slot?.order ?? Infinity))[0];
      return selectOnPhone(doctor, clinic ?? soonest.clinic);
    }
    dropRoute();
    focus = clinic?.id ?? (doctor.places.length === 1 ? doctor.places[0].clinic.id : null);
    chosen = doctor;
    highlight();
    requestAnimationFrame(() => {
      if (clinic) map.easeTo({ center: [clinic.lng, clinic.lat], zoom: 15.2, offset: clearCentre() });
      else fitClinics(map, doctor.places.map(p => p.clinic), 15.5);
    });
  }

  function selectFromMarker(doctor, clinic) {
    if (focus === clinic.id) return showRoute(doctor, clinic);
    if (isPhone()) return selectOnPhone(doctor, clinic);
    dropRoute();
    focus = clinic.id;
    if (!hinted) {
      hinted = true;
      showMessage('Tap the marker again to see the route.', 4);
    }
    chosen = doctor;
    highlight();
    requestAnimationFrame(() => {
      const card = $('list').querySelector(`[data-id="${doctor.id}"]`);
      card.showClinic(clinic.id);
      $('list').scrollTo({ top: card.offsetTop - $('list').offsetTop, behavior: 'smooth' });
      if (map.getZoom() < CLOSE_ZOOM) map.easeTo({ center: [clinic.lng, clinic.lat], zoom: 15.2, offset: clearCentre() });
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
    shrinkCard();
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
      const button = markerButton(place.clinic, doctor, place.slot, beyond ? 'outside' : place.slot?.offset === 0 ? '' : 'later');
      button.addEventListener('click', event => {
        event.stopPropagation();
        shrinkCard();
        if (beyond) showMessage(`Outside "${reach.label}": ${place.clinic.name} is ${place.trip.km.toFixed(1)} km away, about ${place.trip.minutes} min.`, 4);
        else selectFromMarker(doctor, place.clinic);
      });
      button.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') pointAt(button, doctor, place, beyond); });
      button.addEventListener('pointerleave', leaveMarker);
      pins.set(place.clinic.id, new maplibregl.Marker({ element: button, anchor: 'top-left', offset: MARKER_TIP })
        .setLngLat([place.clinic.lng, place.clinic.lat]));
    }
    // Ticks survive a filter change for doctors who are still listed.
    for (const id of ticked) if (!results.some(d => d.id === id)) ticked.delete(id);
    const before = [...$('list').children].map(card => card.dataset.id).join();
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
    if (before !== results.map(d => d.id).join()) bringInCards();
    writeHeading();
    highlight();
    fitNearby();
  }

  // The circle the ETA or distance filter reaches, with its label at the top.
  const reachLabel = new maplibregl.Marker({ element: element('div', 'reach-label') });
  let stopReach = () => {};
  let drawnReach = null;
  function drawReach() {
    reachLabel.remove();
    stopReach();
    const key = reach && `${reach.label} ${you.lat} ${you.lng}`;
    const isNew = key !== drawnReach;
    drawnReach = key;
    if (!reach) return map.getSource('reach').setData({ type: 'FeatureCollection', features: [] });
    const { radius } = reach;
    const points = circlePoints(you, radius);
    const draw = share => map.getSource('reach').setData({
      type: 'Feature',
      properties: { colour: `rgba(67, 78, 162, ${share})` },
      geometry: { type: 'Polygon', coordinates: [share < 1 ? circlePoints(you, radius * (0.85 + 0.15 * share)) : points] }
    });
    // A new circle grows outwards from the person; the label follows once it is there.
    if (isNew) stopReach = tween(280, EASE_OUT, draw);
    else draw(1);
    reachLabel.getElement().textContent = reach.label;
    reachLabel.setLngLat(points[0]).addTo(map);
    if (isNew) reachLabel.getElement().animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: calm.matches ? 0 : 280, fill: 'backwards' });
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
    const bounds = new maplibregl.LngLatBounds();
    for (const place of [...near, you]) bounds.extend([place.lng, place.lat]);
    // In a very narrow window everything would shrink into one cluster, so stay near the user instead.
    const fits = ticked.size || (map.cameraForBounds(bounds, { padding: mapPadding() })?.zoom ?? 0) >= 12;
    if (near.length && fits) fitClinics(map, [...near, you], ticked.size || near.length < 4 ? 14.5 : CARD_ZOOM - 0.1);
    else if (near.length) map.easeTo({ center: [you.lng, you.lat], zoom: 12.6, offset: clearCentre() });
    else map.easeTo({ center: [you.lng, you.lat], zoom: 13.6, offset: clearCentre() });
    away = false;
    offerAll();
  }

  map.once('style.load', () => {
    map.addSource('reach', { type: 'geojson', data: pointsOf([]) });
    map.addLayer({ id: 'reach-area', type: 'fill', source: 'reach', paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': 0.1 } });
    map.addLayer({ id: 'reach-edge', type: 'line', source: 'reach', paint: { 'line-color': ['get', 'colour'], 'line-width': 1 } });
    for (const name of SOURCES) {
      map.addSource(name, { type: 'geojson', cluster: true, clusterRadius: 64, clusterMaxZoom: CARD_ZOOM - 1, clusterProperties: { today: ['+', ['get', 'today']] }, data: pointsOf([]) });
      // An invisible layer, so that MapLibre loads the source.
      map.addLayer({ id: `${name}-hidden`, type: 'circle', source: name, paint: { 'circle-opacity': 0, 'circle-radius': 1 } });
    }
    map.on('render', redraw);
    show();
  });
  const filters = createFilters(show);

  map.on('movestart', shrinkCard);
  map.on('click', () => {
    if (!chosen) return;
    dropRoute();
    chosen = null;
    highlight();
  });
  $('speciality').addEventListener('change', show);

  setUpSheet();
  // On mobile "Show all doctors" rides above the pull-up list, and above the route card when it is open.
  const lift = new ResizeObserver(() => {
    const card = $('route-card').offsetHeight;
    allButton.style.setProperty('--clear', `${card ? card + 166 : ($('doctor-sheet').offsetHeight || $('panel').offsetHeight) + 10}px`);
  });
  lift.observe($('panel'));
  lift.observe($('route-card'));
  lift.observe($('doctor-sheet'));
  $('collapse').addEventListener('click', () => {
    setCollapsed(!document.querySelector('.app').classList.contains('collapsed'));
    if (!away && !chosen) fitNearby();
  });
  setUpViewSwitch(map, () => {
    filters.close();
    dropRoute();
    chosen = null;
    highlight();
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

function locateControl(onClick) {
  const group = element('div', 'maplibregl-ctrl maplibregl-ctrl-group');
  const button = element('button', 'locate');
  button.innerHTML = TARGET_ICON;
  button.type = 'button';
  button.title = 'Back to me';
  button.setAttribute('aria-label', 'Back to me');
  button.addEventListener('click', onClick);
  group.append(button);
  return { onAdd: () => group, onRemove: () => group.remove() };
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
  // At full height the list stops just under the filters.
  const full = `calc(100% - ${document.querySelector('header').offsetHeight + $('filters').offsetHeight}px)`;
  $('panel').style.setProperty('--sheet', size === 'full' ? full : SHEET[size]);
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
    $('panel').classList.add('dragging');
    $('panel').style.setProperty('--sheet', `${Math.max(100, startHeight + (startY - event.clientY) / appScale())}px`);
  });
  handle.addEventListener('pointerup', () => {
    startY = null;
    $('panel').classList.remove('dragging');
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
