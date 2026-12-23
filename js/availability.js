// Works out when a doctor is next free, and roughly how far a clinic is.
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The current time in India, read with the getUTC... methods.
// For testing, add ?now=2026-12-23T14:00 to the page address.
function indiaNow() {
  const test = new URLSearchParams(location.search).get('now');
  const date = test ? new Date(`${test}Z`) : null;
  return date && !Number.isNaN(date.getTime()) ? date : new Date(Date.now() + 330 * 60000);
}

const toMinutes = text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));

function clock(minutes) {
  const hour = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
}

// The first half-hour slot from now, looking up to a week ahead.
// "window" narrows it to certain days (first to last) and hours (from to to).
function nextSlot(schedule, now, window = { first: 0, last: 7, from: 0, to: 1440 }) {
  const nowMinutes = Math.ceil((now.getUTCHours() * 60 + now.getUTCMinutes()) / 30) * 30;
  for (let offset = window.first; offset <= window.last; offset += 1) {
    const day = DAY_NAMES[(now.getUTCDay() + offset) % 7];
    const starts = schedule
      .filter(s => s.days.includes(day))
      .map(s => ({
        start: Math.max(toMinutes(s.from), window.from, offset === 0 ? nowMinutes : 0),
        end: Math.min(toMinutes(s.to), window.to)
      }))
      .filter(s => s.start < s.end)
      .map(s => s.start);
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
function trafficMinutes(km, now = indiaNow()) {
  const hour = now.getUTCHours();
  const weekend = now.getUTCDay() % 6 === 0;
  let speed = 18;                                                                 // daytime, km an hour
  if (hour >= 22 || hour < 7) speed = 30;                                         // night
  else if (!weekend && ((hour >= 8 && hour < 11) || (hour >= 17 && hour < 21))) speed = 13;   // rush hour
  return Math.max(3, Math.round(km / speed * 60));
}

// The distance is a guess until a real route arrives: straight line plus 30%.
function estimateTrip(from, to) {
  const rad = degrees => degrees * Math.PI / 180;
  const a = Math.sin(rad(to.lat - from.lat) / 2) ** 2
    + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(a)) * 1.3;
  return { km, minutes: trafficMinutes(km) };
}
