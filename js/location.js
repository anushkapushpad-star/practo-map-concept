// The editable location boxes: use my location, pick a popular area, or type one.
// The list is built in, so nothing typed here is sent anywhere.
const POPULAR = [
  ['Indiranagar', 12.9784, 77.6408], ['Koramangala', 12.9352, 77.6245], ['HSR Layout', 12.9116, 77.6474],
  ['Jayanagar', 12.9308, 77.5838], ['Whitefield', 12.9698, 77.7500], ['Malleshwaram', 13.0031, 77.5643]
];
const AREAS = [...POPULAR,
  ['Domlur', 12.9610, 77.6387], ['Ulsoor', 12.9812, 77.6284], ['CV Raman Nagar', 12.9855, 77.6639],
  ['BTM Layout', 12.9166, 77.6101], ['JP Nagar', 12.9063, 77.5857], ['Bellandur', 12.9304, 77.6784],
  ['Marathahalli', 12.9569, 77.7011], ['MG Road', 12.9756, 77.6066], ['Basavanagudi', 12.9421, 77.5755],
  ['Rajajinagar', 12.9915, 77.5544], ['Hebbal', 13.0358, 77.5970], ['Yelahanka', 13.1007, 77.5963]
];

// The black target, shared by the map button and "Use my location".
const TARGET_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/><circle class="dot-fill" cx="12" cy="12" r="3.8"/></svg>';

const insideBangalore = (lat, lng) => lat > 12.83 && lat < 13.15 && lng > 77.45 && lng < 77.80;

// A text box with a list of suggestions under it.
// suggest(typed) gives the rows: { label, className, pick } or { heading }. Enter takes the first match.
function setUpPicker(input, list, suggest) {
  let current = input.value;
  let first = null;

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  }

  function open(typed) {
    const query = typed.trim().toLowerCase();
    const rows = suggest(query);
    first = rows.find(row => row.pick && !row.notFirst) || null;
    list.replaceChildren(...rows.map(row => {
      if (row.heading) return element('li', 'heading', row.heading);
      const item = element('li');
      const button = element('button', row.className, row.label);
      button.type = 'button';
      if (row.icon) button.insertAdjacentHTML('afterbegin', row.icon);
      button.addEventListener('click', () => take(row));
      item.append(button);
      return item;
    }));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function take(row) {
    input.value = current;
    close();
    input.blur();
    row.pick();
  }

  input.addEventListener('focus', () => { input.select(); open(''); });
  input.addEventListener('click', () => { if (list.hidden) open(''); });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && first) take(first);
    if (event.key === 'Escape') { input.value = current; close(); input.blur(); }
  });
  // Leave the box as it was if nothing was picked.
  input.parentElement.addEventListener('focusout', event => {
    if (input.parentElement.contains(event.relatedTarget)) return;
    input.value = current;
    close();
  });
  // Keep the box focused while an option is being clicked.
  list.addEventListener('pointerdown', event => event.preventDefault());

  return { set(text) { current = input.value = text; } };
}

// boxes: [input, list] pairs that always show the same place (home screen and results screen).
function setUpLocation(boxes, onChange, say) {
  const pickers = boxes.map(([input, list]) => setUpPicker(input, list, suggest));

  function choose(name, lat, lng) {
    for (const picker of pickers) picker.set(name);
    onChange({ name, lat, lng });
  }

  function useMine() {
    say('Finding you…', 30);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (insideBangalore(coords.latitude, coords.longitude)) {
          say('Showing doctors near you', 2);
          choose('My location', coords.latitude, coords.longitude);
        } else {
          say('You seem to be outside Bangalore. Showing Indiranagar instead.', 5);
          choose(...AREAS[0]);
        }
      },
      // The place already chosen stays as it is.
      error => say(error.code === error.PERMISSION_DENIED
        ? 'To use your location, allow it for this site in your browser, then tap again.'
        : 'Your location could not be found. Please try again.', 6),
      { timeout: 30000, maximumAge: 300000 });
  }

  function suggest(query) {
    const matches = query ? AREAS.filter(([name]) => name.toLowerCase().includes(query)) : POPULAR;
    return [
      { label: 'Use my location', className: 'mine', icon: TARGET_ICON, pick: useMine, notFirst: true },
      { heading: query ? 'Matching areas' : 'Popular in Bangalore' },
      ...matches.map(area => ({ label: area[0], pick: () => choose(...area) })),
      ...(matches.length ? [] : [{ heading: 'No area by that name' }])
    ];
  }
}
