// The two thumbs-up markers, drawn from marker/marker 1.svg and marker 2.svg, with live text.
const THUMB_PATH = 'M59 25.46C59 21.05 55.42 17.46 51 17.46H38.39C37.22 17.46 36.29 16.45 36.4 15.28L36.78 11.19C37.07 6.17 34.5 1.03 29.55.21 29.22.15 28.89.11 28.57.08 27.57-.01 26.53-.01 25.76.01 25.03.04 24.39.49 24.08 1.16 23.05 3.35 20.55 8.34 17.94 11.19 14.58 14.86 8.3 17.96 4.71 19.53 3.11 20.24 2.06 21.84 2.15 23.58L3.36 47.6C3.68 53.99 8.95 59 15.34 59H42.18C45.45 59 48.4 57.01 49.61 53.96L58.43 31.86C58.81 30.91 59 29.91 59 28.89Z';
const BASE_SMALL = 'M16.1 19.96C17.52 16.66 21.37 15.18 24.64 16.66 24.92 16.79 25.22 16.85 25.53 16.85H50C53.85 16.85 56.7 20.41 55.86 24.16L50.12 49.74C50.04 50.09 49.93 50.44 49.79 50.77L47 57.33 28.87 69.42C26.62 70.92 23.65 70.73 21.61 68.97L6.89 56.22C6.59 55.96 6.32 55.65 6.11 55.3L5.2 53.82C3.82 51.6 3.62 48.84 4.66 46.44Z';
const BASE_WIDE = 'M16.1 19.96C17.52 16.66 21.37 15.18 24.64 16.66 24.92 16.79 25.22 16.85 25.53 16.85H124C127.31 16.85 130 19.54 130 22.85V50.85C130 54.12 127.38 56.79 124.11 56.85L97.17 57.33H47L28.87 69.42C26.62 70.92 23.65 70.73 21.61 68.97L6.89 56.22C6.59 55.96 6.32 55.65 6.11 55.3L5.2 53.82C3.82 51.6 3.62 48.84 4.66 46.44Z';

// Where the marker's tip sits inside the drawing; the map places this point on the clinic.
const MARKER_TIP = [-25, -70];

// The wide marker, used when zoomed in, also has room for the number of patients.
function markerSvg(wide, doctor, slot) {
  const width = wide ? 134 : 60;
  let panel = '';
  if (wide) {
    const label = !slot ? 'No slots' : slot.offset === 0 ? 'Next available' : slot.day;
    const time = slot ? slot.time : '–';
    panel = `<text x="65" y="29" class="mk-label">${label}</text>`
      + `<text x="31" y="29" text-anchor="middle" class="mk-patients">${doctor.stories} patients</text>`
      + `<text x="65" y="48" class="mk-time${time.length > 5 ? ' long' : ''}${slot?.offset === 0 ? ' today' : ''}">${time}</text>`;
  }
  return `<svg class="${wide ? 'mk-wide' : 'mk-small'}" width="${width}" height="79" viewBox="0 0 ${width} 79" aria-hidden="true">`
    + `<path class="mk-base" d="${wide ? BASE_WIDE : BASE_SMALL}"/>`
    + `<path class="mk-thumb" d="${THUMB_PATH}"/>`
    + `<text x="31" y="${wide ? 48 : 45}" text-anchor="middle" class="mk-score">${doctor.recommend}%</text>`
    + `${panel}</svg>`;
}

// state 'later' (light blue-purple): the doctor is free today, but at another clinic.
// state 'outside' (grey): beyond the ETA or distance filter.
function markerButton(clinic, doctor, slot, state) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `mk ${state}`;
  // The frosted layer sits behind each drawing, cut to the shape of its white part.
  const glass = (kind, width, path) => `<span class="mk-glass ${kind}" style="width:${width}px;clip-path:path('${path}')"></span>`;
  button.innerHTML = glass('mk-small', 60, BASE_SMALL) + glass('mk-wide', 134, BASE_WIDE)
    + markerSvg(false, doctor, slot) + markerSvg(true, doctor, slot);
  const when = slot ? `next available ${slot.day} ${slot.time}` : 'no slots this week';
  button.setAttribute('aria-label', `${doctor.name}, ${clinic.name}, ${doctor.recommend}% recommend, ${doctor.stories} patients, ${when}`);
  return button;
}
