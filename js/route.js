// The driving route from the chosen location to a clinic.
// Routes come from the free OpenStreetMap routing server run by FOSSGIS (no key).
// Its fair-use limit is one request a second, so answers are kept and requests spaced out.
const ROUTE_URL = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';

function createRoute(map, onClear) {
  const card = $('route-card');
  const found = new Map();
  let latest = 0;            // a newer request or a clear makes older answers stale
  let lastRequest = 0;
  // Without the station list the card simply leaves the metro out.
  const metro = fetch('data/metro.json').then(r => r.ok ? r.json() : null).catch(() => null);

  const point = p => `${p.lng.toFixed(4)},${p.lat.toFixed(4)}`;
  const line = (coordinates, estimate) => ({ type: 'Feature', properties: { estimate }, geometry: { type: 'LineString', coordinates } });

  function draw(data) {
    if (!map.getSource('route')) {
      const layout = { 'line-cap': 'round', 'line-join': 'round' };
      map.addSource('route', { type: 'geojson', data });
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout, paint: { 'line-color': '#ffffff', 'line-width': 9 } });
      map.addLayer({ id: 'route-road', type: 'line', source: 'route', layout, filter: ['==', ['get', 'estimate'], false], paint: { 'line-color': '#2d218e', 'line-width': 5 } });
      map.addLayer({ id: 'route-guess', type: 'line', source: 'route', filter: ['==', ['get', 'estimate'], true], paint: { 'line-color': '#2d218e', 'line-width': 4, 'line-dasharray': [2, 2] } });
    } else {
      map.getSource('route').setData(data);
    }
  }

  async function lookUp(from, clinic) {
    const key = `${point(from)};${point(clinic)}`;
    if (found.has(key)) return found.get(key);
    const wait = lastRequest + 1100 - Date.now();
    lastRequest = Date.now() + Math.max(0, wait);
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    const response = await fetch(`${ROUTE_URL}${key}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`Route service: ${response.status}`);
    const route = (await response.json()).routes?.[0];
    if (!route) throw new Error('Route service: no route');
    // The server's own time assumes empty roads, so only its path and distance are used.
    const result = { coordinates: route.geometry.coordinates, km: route.distance / 1000 };
    found.set(key, result);
    return result;
  }

  function modeIcon(mode) {
    const icon = element('span', 'mode-icon');
    icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${MODE_ICONS[mode]}</svg>`;
    return icon;
  }

  // The best way to travel at the top, the others in a row below it.
  function fillCard(clinic, from, km, modes, detail) {
    const [best, ...others] = modes;
    const close = element('button', 'close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close route');
    close.addEventListener('click', clear);
    const link = element('a', 'btn directions', 'Directions');
    link.append(element('small', '', 'Opens in Google Maps'));
    link.href = `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${clinic.lat},${clinic.lng}&travelmode=${MAPS_MODES[best.mode]}`;
    link.target = '_blank';
    link.rel = 'noopener';
    const text = element('div');
    const headline = element('div', 'eta', `${best.minutes} min · ${km.toFixed(1)} km`);
    headline.append(element('span', 'best', BEST_LABELS[best.mode]));
    text.append(headline, element('div', 'clinic', `To ${clinic.name}, ${clinic.area}`));
    const top = element('div', 'route-top');
    top.append(modeIcon(best.mode), text, close);
    const rest = element('div', 'modes');
    for (const m of others) {
      const item = element('div', 'mode');
      item.append(modeIcon(m.mode), element('span', '', MODE_NAMES[m.mode]), element('b', '', `${m.minutes} min`));
      rest.append(item);
    }
    card.replaceChildren(top, rest);
    const train = modes.find(m => m.mode === 'metro');
    if (train) card.append(element('div', 'muted', `Metro: ${train.start} to ${train.end} · ${train.walk} min walk`));
    card.append(element('div', 'muted', detail), link);
    card.hidden = false;
  }

  function frame(coordinates) {
    const bounds = new maplibregl.LngLatBounds();
    for (const c of coordinates) bounds.extend(c);
    // Above the card and "Show all doctors", always leaving some room on a short screen.
    const height = map.getContainer().clientHeight;
    const wanted = card.offsetHeight + (isPhone() ? 220 : 40);
    const top = Math.max(120, Math.min(isPhone() ? 130 : 150, height - wanted - 140));
    const bottom = Math.max(0, Math.min(wanted, height - top - 60));
    const sides = isPhone() ? { left: 45, right: 125 } : { left: mapPadding().left + 20, right: 170 };
    const padding = { top, bottom, ...sides };
    map.fitBounds(bounds, { padding, maxZoom: 15.5 });
  }

  // Draws the route and returns the trip, or null if it is no longer wanted.
  async function show(from, clinic, estimate) {
    const mine = ++latest;
    card.replaceChildren(element('div', 'muted', 'Finding the route…'));
    card.hidden = false;
    let result;
    try {
      result = await lookUp(from, clinic);
    } catch (error) {
      console.warn(error);
    }
    const lines = await metro;
    if (mine !== latest) return null;
    const coordinates = result?.coordinates ?? [[from.lng, from.lat], [clinic.lng, clinic.lat]];
    const trip = result ? { km: result.km, minutes: trafficMinutes(result.km) } : estimate;
    draw(line(coordinates, !result));
    fillCard(clinic, from, trip.km, travelModes(from, clinic, trip.km, lines),
      result ? 'Typical times, not live. The line is the road route.' : 'Route unavailable. This is an estimate from the straight line.');
    frame(coordinates);
    return result ? trip : null;
  }

  function clear() {
    latest += 1;
    card.hidden = true;
    map.getSource('route')?.setData({ type: 'FeatureCollection', features: [] });
    onClear();
  }

  return { show, clear };
}
