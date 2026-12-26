// Works out when a doctor is next free, and roughly how far a clinic is.
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The app does not follow the real time. It is always this Wednesday afternoon, so that every visit
// shows a mix of doctors who are free today and later. Read it with the getUTC... methods.
// To see another time, add for example ?now=2026-12-26T20:30 to the page address.
const DEMO_TIME = '2026-12-23T14:00';
function indiaNow() {
  const asked = new Date(`${new URLSearchParams(location.search).get('now')}Z`);
  return Number.isNaN(asked.getTime()) ? new Date(`${DEMO_TIME}Z`) : asked;
}
const toMinutes = text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));

function clock(minutes) {
  const hour = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
}

const SLOT = 15;              // minutes between appointments

// Made-up bookings: about two in three times are already taken, so that doctors are not all free at once.
// The same clinic, day and time always give the same answer.
function isTaken(clinic, day, minutes) {
  let mix = 7;
  for (const letter of `${clinic}${day}${minutes}`) mix = Math.imul(mix ^ letter.charCodeAt(0), 16777619);
  mix = Math.imul(mix ^ (mix >>> 15), 2246822507);
  return ((mix ^ (mix >>> 13)) >>> 0) % 3 !== 0;
}

// The first free time from now at one of a doctor's clinics, looking up to a week ahead.
// "window" narrows it to certain days (first to last) and hours (from to to).
function nextSlot({ clinic, schedule }, now, window = { first: 0, last: 7, from: 0, to: 1440 }) {
  const nowMinutes = Math.ceil((now.getUTCHours() * 60 + now.getUTCMinutes()) / SLOT) * SLOT;
  for (let offset = window.first; offset <= window.last; offset += 1) {
    const day = DAY_NAMES[(now.getUTCDay() + offset) % 7];
    const starts = [];
    for (const session of schedule.filter(s => s.days.includes(day))) {
      const last = toMinutes(session.to) - SLOT;      // always free, so a clinic that is still open has a time
      const end = Math.min(last, window.to - SLOT);
      let minutes = Math.max(toMinutes(session.from), window.from, offset === 0 ? nowMinutes : 0);
      while (minutes < end && minutes !== last && isTaken(clinic, day, minutes)) minutes += SLOT;
      if (minutes <= end && (minutes === last || !isTaken(clinic, day, minutes))) starts.push(minutes);
    }
    if (starts.length) {
      const minutes = Math.min(...starts);
      const order = offset * 1440 + minutes;
      if (order > (window.latest ?? Infinity)) return null;
      const dayLabel = offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : day;
      return { offset, minutes, day: dayLabel, time: clock(minutes), order };
    }
  }
  return null;
}

// Minutes to drive, allowing for typical Bangalore traffic at this time of day.
// These are assumed average speeds, not live traffic.
function trafficSpeed(now) {
  const hour = now.getUTCHours();
  const weekend = now.getUTCDay() % 6 === 0;
  if (hour >= 22 || hour < 7) return 30;                                         // night, km an hour
  if (!weekend && ((hour >= 8 && hour < 11) || (hour >= 17 && hour < 21))) return 13;   // rush hour
  return 18;                                                                      // daytime
}

const trafficMinutes = (km, now = indiaNow()) => Math.max(3, Math.round(km / trafficSpeed(now) * 60));

const ROAD_FACTOR = 1.3;      // roads are taken to be 30% longer than the straight line

// How far the ETA and distance filters reach, or null if neither is set.
// "km" is by road; "radius" is the same reach as a straight line, for the circle on the map.
function filterReach(filters, now) {
  const limits = [];
  if (filters.eta) limits.push({ km: (filters.eta - 0.5) / 60 * trafficSpeed(now), key: 'eta' });   // minutes are rounded
  if (filters.distance) limits.push({ km: filters.distance, key: 'distance' });
  if (!limits.length) return null;
  const { km, key } = limits.sort((a, b) => a.km - b.km)[0];
  return { km, radius: km / ROAD_FACTOR, label: choiceLabel(key, filters) };
}

// The points of a circle on the map, starting at the north.
function circlePoints(centre, radius) {
  const points = [];
  for (let i = 0; i <= 96; i += 1) {
    const angle = i / 96 * 2 * Math.PI;
    points.push([
      centre.lng + radius / (111.195 * Math.cos(centre.lat * Math.PI / 180)) * Math.sin(angle),
      centre.lat + radius / 111.195 * Math.cos(angle)
    ]);
  }
  return points;
}

// The distance is a guess until a real route arrives.
function estimateTrip(from, to) {
  const rad = degrees => degrees * Math.PI / 180;
  const a = Math.sin(rad(to.lat - from.lat) / 2) ** 2
    + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(a)) * ROAD_FACTOR;
  return { km, minutes: trafficMinutes(km) };
}

// The day of a free time. On the map: "Today", "Thu". In lists there is room for "Tomorrow (Thu)".
// A week ahead has the same weekday as today, so it is written as a date: "30 Dec".
function shortDay(slot) {
  if (slot.offset === 0) return 'Today';
  const date = indiaNow();
  date.setUTCDate(date.getUTCDate() + slot.offset);
  if (slot.offset < 7) return DAY_NAMES[date.getUTCDay()];
  return `${date.getUTCDate()} ${date.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}`;
}
const longDay = slot => slot.offset === 1 ? `Tomorrow (${shortDay(slot)})` : shortDay(slot);
