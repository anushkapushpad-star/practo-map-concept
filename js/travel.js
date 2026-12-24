// Travel times by bike, auto, metro and on foot, best one first.
// All speeds are assumed averages for Bangalore, not live figures.
const WALK_SPEED = 4.8;                          // km an hour
const BIKE_SPEED = { 13: 18, 18: 23, 30: 32 };   // for each traffic speed: a motorbike slips through jams
const METRO = { speed: 33, wait: 4, change: 5, walk: 15 };   // km an hour, then minutes; "walk" is the most at either end

// Basic line icons.
const MODE_ICONS = {
  bike: '<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="M5.5 16.5L9 11h6l3.5 5.5M15 11l-1.5-4.5H17M6.5 8.5H11"/>',
  auto: '<path d="M4.5 17.5H3V9a4.5 4.5 0 0 1 4.5-4.5h5.5c2.5 0 4 3 5 7.5l2.5 2v3.5h-1M15.5 17.5H9M3 12.5h5V8.5h5.5l1.5 4.5v4.5"/><circle cx="6.8" cy="18" r="2.2"/><circle cx="17.5" cy="18" r="2.2"/>',
  metro: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 10.5h14M9 17l-2.5 4M15 17l2.5 4M9 13.8h.01M15 13.8h.01"/>',
  walk: '<circle cx="13" cy="4" r="1.8"/><path d="M12.5 8.5L11 14l3.5 3 1 5M11 14l-2.5 7.5M12.5 8.5L8.5 11v3M12.5 8.5l2 3.5 3 1"/>'
};
const MODE_NAMES = { bike: 'Bike', auto: 'Auto', metro: 'Metro', walk: 'Walk' };
const BEST_LABELS = { bike: 'Best by bike', auto: 'Best by auto', metro: 'Best by metro', walk: 'Best on foot' };
const MAPS_MODES = { bike: 'two-wheeler', auto: 'driving', metro: 'transit', walk: 'walking' };   // for Google Maps

const walkMinutes = km => Math.max(1, Math.round(km / WALK_SPEED * 60));

// Trains run from about 5 am (7 am on Sundays); no new trips are suggested after 11 pm.
function metroRuns(now) {
  const hour = now.getUTCHours();
  return hour >= (now.getUTCDay() === 0 ? 7 : 5) && hour < 23;
}

// The quickest metro trip between two points, or null if no station is near enough to either.
function metroTrip(lines, from, to) {
  const stops = lines.flatMap(l => l.stations.map((s, i) => ({ ...s, line: l.line, i })));
  const walkTo = (point, stop) => walkMinutes(estimateTrip(point, stop).km);
  const exits = new Map(stops.map(s => [s, walkTo(to, s)]).filter(([, walk]) => walk <= METRO.walk));
  let best = null;
  if (!exits.size) return best;
  for (const start of stops) {
    const walk = walkTo(from, start);
    if (walk > METRO.walk) continue;
    // Shortest ride from this station to all the others.
    const ride = new Map([[start, 0]]);
    const waiting = new Set(stops);
    while (waiting.size) {
      let here = null;
      for (const s of waiting) if (ride.has(s) && (!here || ride.get(s) < ride.get(here))) here = s;
      if (!here) break;
      waiting.delete(here);
      for (const s of waiting) {
        let step;
        if (s.line === here.line && Math.abs(s.i - here.i) === 1) step = estimateTrip(here, s).km / ROAD_FACTOR / METRO.speed * 60;
        else if (s.line !== here.line && s.name === here.name) step = METRO.change;
        else continue;
        if (ride.get(here) + step < (ride.get(s) ?? Infinity)) ride.set(s, ride.get(here) + step);
      }
    }
    for (const [end, walkOut] of exits) {
      if (end.name === start.name || !ride.has(end)) continue;
      const minutes = Math.round(walk + METRO.wait + ride.get(end) + walkOut);
      if (!best || minutes < best.minutes) best = { minutes, walk: walk + walkOut, start: start.name, end: end.name };
    }
  }
  return best;
}

// Two or three ways to make the trip. "km" is by road.
function travelModes(from, clinic, km, lines, now = indiaNow()) {
  const auto = trafficMinutes(km, now);
  const modes = [
    { mode: 'bike', minutes: Math.max(2, Math.round(km / BIKE_SPEED[trafficSpeed(now)] * 60)) },
    { mode: 'auto', minutes: auto }
  ];
  // People on foot can ignore one-way streets, so a long way round by road does not count.
  const onFoot = Math.min(km, estimateTrip(from, clinic).km);
  if (onFoot <= 2) {
    modes.push({ mode: 'walk', minutes: walkMinutes(onFoot) });
  } else if (lines && metroRuns(now)) {
    const metro = metroTrip(lines, from, clinic);
    if (metro && metro.minutes <= auto * 1.5) modes.push({ mode: 'metro', ...metro });
  }
  // The quickest wins, but a walk of 10 minutes or less beats finding an auto or parking a bike.
  const rank = m => m.mode === 'walk' && m.minutes <= 10 ? 0 : m.minutes;
  return modes.sort((a, b) => rank(a) - rank(b));
}
