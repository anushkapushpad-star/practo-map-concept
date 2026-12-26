// The markers: a small thumbs-up, a small card when zoomed in, and clusters.
const THUMB_PATH = 'M59 25.46C59 21.05 55.42 17.46 51 17.46H38.39C37.22 17.46 36.29 16.45 36.4 15.28L36.78 11.19C37.07 6.17 34.5 1.03 29.55.21 29.22.15 28.89.11 28.57.08 27.57-.01 26.53-.01 25.76.01 25.03.04 24.39.49 24.08 1.16 23.05 3.35 20.55 8.34 17.94 11.19 14.58 14.86 8.3 17.96 4.71 19.53 3.11 20.24 2.06 21.84 2.15 23.58L3.36 47.6C3.68 53.99 8.95 59 15.34 59H42.18C45.45 59 48.4 57.01 49.61 53.96L58.43 31.86C58.81 30.91 59 29.91 59 28.89Z';
const BASE_SMALL = 'M16.1 19.96C17.52 16.66 21.37 15.18 24.64 16.66 24.92 16.79 25.22 16.85 25.53 16.85H50C53.85 16.85 56.7 20.41 55.86 24.16L50.12 49.74C50.04 50.09 49.93 50.44 49.79 50.77L47 57.33 28.87 69.42C26.62 70.92 23.65 70.73 21.61 68.97L6.89 56.22C6.59 55.96 6.32 55.65 6.11 55.3L5.2 53.82C3.82 51.6 3.62 48.84 4.66 46.44Z';

// Where the tip sits inside the marker's box; the map places this point on the clinic.
const TIP_X = 18;
const MARKER_TIP = [-TIP_X, -60];

const pen = document.createElement('canvas').getContext('2d');
function textWidth(text, size, weight = 400) {
  pen.font = `${weight} ${size}px Lato, system-ui, sans-serif`;
  return pen.measureText(text).width;
}

// The thumb with the percentage, 34 pixels wide. The unseen square makes it easier to tap.
function thumbSvg(doctor) {
  return '<svg class="mk-small" width="34" height="44.8" viewBox="0 0 60 79" aria-hidden="true">'
    + '<rect class="mk-hit" x="-8" y="-4" width="76" height="80"/>'
    + `<path class="mk-base" d="${BASE_SMALL}"/><path class="mk-thumb" d="${THUMB_PATH}"/>`
    + `<text x="31" y="45" text-anchor="middle" class="mk-score">${doctor.recommend}%</text></svg>`;
}

// The card: recommendation and patients in the coloured strip, the next free time below it.
function cardSvg(doctor, slot) {
  const score = `${doctor.recommend}%`;
  const patients = `(${doctor.stories})`;
  const time = slot ? `${shortDay(slot)}, ${slot.time}` : 'No slots';
  const patientsX = 27 + textWidth(score, 13, 700) + 7;
  const right = Math.ceil(Math.max(patientsX + textWidth(patients, 12), 10 + textWidth(time, 13, 700)) + 10);
  const outline = `M8 1H${right - 7}a7 7 0 0 1 7 7V43a7 7 0 0 1 -7 7H25L18 59L11 50H8a7 7 0 0 1 -7 -7V8a7 7 0 0 1 7 -7Z`;
  return `<svg class="mk-wide" style="--w:${right + 2}px" width="${right + 2}" height="60" viewBox="0 0 ${right + 2} 60" aria-hidden="true">`
    + `<path class="mk-base" d="${outline}"/>`
    + `<path class="mk-strip" d="M1 26V8a7 7 0 0 1 7 -7H${right - 7}a7 7 0 0 1 7 7V26Z"/>`
    + `<path class="mk-icon" transform="translate(9 6) scale(.24)" d="${THUMB_PATH}"/>`
    + `<text x="27" y="18" class="mk-percent">${score}</text>`
    + `<text x="${patientsX.toFixed(1)}" y="18" class="mk-patients">${patients}</text>`
    + `<text x="10" y="42.5" class="mk-time${slot?.offset === 0 ? ' today' : ''}">${time}</text></svg>`;
}

// "3 PM" for today, "Thu 10 AM" for any other day.
function shortTime(slot) {
  if (!slot) return 'No slots';
  return slot.offset === 0 ? slot.time : `${shortDay(slot)} ${slot.time}`;
}

// On mobile the card is a single line: recommendation and next free time. The unseen box is for tapping.
function pillSvg(doctor, slot) {
  const score = `${doctor.recommend}%`;
  const time = shortTime(slot);
  const split = Math.ceil(23 + textWidth(score, 12, 700) + 6);
  const right = Math.ceil(split + 7 + textWidth(time, 12, 700) + 8);
  const outline = `M8 1H${right - 7}a7 7 0 0 1 7 7V20a7 7 0 0 1 -7 7H24L18 35L12 27H8a7 7 0 0 1 -7 -7V8a7 7 0 0 1 7 -7Z`;
  return `<svg class="mk-pill" style="--w:${right + 2}px" width="${right + 2}" height="36" viewBox="0 0 ${right + 2} 36" aria-hidden="true">`
    + `<rect class="mk-hit" y="-8" width="${right + 2}" height="44"/><path class="mk-base" d="${outline}"/>`
    + `<path class="mk-strip" d="M${split} 1H8a7 7 0 0 0 -7 7V20a7 7 0 0 0 7 7H${split}Z"/>`
    + `<path class="mk-icon" transform="translate(7 7.5) scale(.22)" d="${THUMB_PATH}"/>`
    + `<text x="23" y="18.3" class="mk-percent">${score}</text>`
    + `<text x="${split + 7}" y="18.3" class="mk-time${slot?.offset === 0 ? ' today' : ''}">${time}</text></svg>`;
}

// The card while the mouse is on it: the same card, grown upwards by who, where and how much.
// Without room above or beside it the card moves over, and loses its tip.
const growthOf = doctor => doctor.places?.length > 1 ? 74 : 58;
function fullCardSvg(doctor, place, shift) {
  const { slot, clinic, trip, fee } = place;
  const score = `${doctor.recommend}%`;
  const patients = `(${doctor.stories} patients)`;
  const time = slot ? `${shortDay(slot)}, ${slot.time}` : 'No slots';
  const more = `${trip.km.toFixed(1)} km \u00b7 \u20b9${fee}`;
  const others = (doctor.places?.length ?? 1) - 1;
  const also = others > 0 ? `Also at ${others} more ${others === 1 ? 'clinic' : 'clinics'}` : '';
  const growth = growthOf(doctor);
  const patientsX = 27 + textWidth(score, 13, 700) + 7;
  const right = Math.ceil(Math.max(patientsX + textWidth(patients, 12), 10 + textWidth(time, 13, 700),
    10 + textWidth(doctor.name, 14, 700), 10 + textWidth(clinic.name, 13), 10 + textWidth(more, 12), 10 + textWidth(also, 12)) + 10);
  const { x, y, flip, moved } = shift(right + 2);
  const foot = 50 + growth;
  const at = flip ? right - 17 : 18;
  const tip = moved || y ? '' : `H${at + 7}L${at} ${foot + 9}L${at - 7} ${foot}`;
  const outline = `M8 1H${right - 7}a7 7 0 0 1 7 7V${foot - 7}a7 7 0 0 1 -7 7${tip}H8a7 7 0 0 1 -7 -7V8a7 7 0 0 1 7 -7Z`;
  return `<svg class="mk-full" style="top:${1 - growth + y}px; left:${x}px; transform-origin:${at}px ${59 + growth}px" width="${right + 2}" height="${foot + 10}" viewBox="0 0 ${right + 2} ${foot + 10}" aria-hidden="true">`
    + `<path class="mk-base" d="${outline}"/>`
    + `<path class="mk-strip" d="M1 26V8a7 7 0 0 1 7 -7H${right - 7}a7 7 0 0 1 7 7V26Z"/>`
    + `<path class="mk-icon" transform="translate(9 6) scale(.24)" d="${THUMB_PATH}"/>`
    + `<text x="27" y="18" class="mk-percent">${score}</text>`
    + `<text x="${patientsX.toFixed(1)}" y="18" class="mk-patients">${patients}</text>`
    + `<text x="10" y="42.5" class="mk-time${slot?.offset === 0 ? ' today' : ''}">${time}</text>`
    + `<path class="mk-rule" d="M10 51.5H${right - 8}"/>`
    + `<text x="10" y="69" class="mk-name">${doctor.name}</text>`
    + `<text x="10" y="85" class="mk-clinic">${clinic.name}</text>`
    + `<text x="10" y="101" class="mk-more">${more}</text>`
    + `<text x="10" y="117" class="mk-more">${also}</text></svg>`;
}

// state 'later' (light blue-purple): the next free time is tomorrow or later.
// state 'outside' (grey): beyond the ETA or distance filter.
function markerButton(clinic, doctor, slot, state) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `mk ${state}`;
  button.innerHTML = `<span class="mk-body">${thumbSvg(doctor)}${cardSvg(doctor, slot)}${pillSvg(doctor, slot)}</span>`;
  button.cardWidth = Number(button.querySelector('.mk-wide').getAttribute('width'));
  button.pillWidth = Number(button.querySelector('.mk-pill').getAttribute('width'));
  const when = slot ? `next available ${longDay(slot)} ${slot.time}` : 'no slots this week';
  button.setAttribute('aria-label', `${doctor.name}, ${clinic.name}, ${doctor.recommend}% recommend, ${doctor.stories} patients, ${when}`);
  return button;
}

// A cluster says how many clinics it holds and how many are free today.
function clusterButton(count, today, source) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `cluster ${source}${today || source === 'outside' ? '' : ' later'}`;
  const free = today && source !== 'outside' ? `<small>${today} free today</small>` : '';
  button.innerHTML = `<span class="cluster-body"><b>${count}</b><span>clinics${free}</span></span>`;
  button.setAttribute('aria-label', `${count} clinics${free ? `, ${today} free today` : ''}, zoom in`);
  return button;
}
// New markers ease out from the cluster they came from, or grow in place.
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
// The same curves as in styles.css.
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)';

// Calls step(0 to 1) on every frame, for things drawn on the map itself. Returns a function that stops it.
function tween(duration, easing, step) {
  if (calm.matches) {
    step(1);
    return () => {};
  }
  const effect = new KeyframeEffect(null, null, { duration, easing, fill: 'forwards' });
  const clock = new Animation(effect);
  clock.play();
  let frame = 0;
  const tick = () => {
    const done = clock.playState === 'finished';
    step(done ? 1 : effect.getComputedTiming().progress ?? 0);
    if (!done) frame = requestAnimationFrame(tick);
  };
  tick();
  return () => {
    cancelAnimationFrame(frame);
    clock.cancel();
  };
}
const fadeIn = node => node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
function animateIn(marker, from) {
  if (calm.matches) return;
  const start = from ? `translate(${from.x}px, ${from.y}px) scale(.5)` : 'scale(.7)';
  marker.getElement().firstElementChild.animate(
    [{ transform: start, opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }],
    { duration: 380, easing: 'cubic-bezier(.2, .8, .2, 1)' }
  );
}
