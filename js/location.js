// The editable location box: use my location, pick a popular area, or type one.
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

const insideBangalore = (lat, lng) => lat > 12.83 && lat < 13.15 && lng > 77.45 && lng < 77.80;

function setUpLocation(onChange, say) {
  const input = $('place');
  const list = $('places');
  let current = input.value;
  let first = null;           // what Enter picks

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  }

  function choose(name, lat, lng) {
    current = input.value = name;
    close();
    input.blur();
    onChange({ name, lat, lng });
  }

  function useMine() {
    close();
    input.blur();
    const fallBack = why => {
      say(`${why} Showing Indiranagar instead.`, 5);
      choose(...AREAS[0]);
    };
    if (!navigator.geolocation) return fallBack('This browser cannot share your location.');
    say('Finding you…', 3);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => insideBangalore(coords.latitude, coords.longitude)
        ? choose('My location', coords.latitude, coords.longitude)
        : fallBack('You seem to be outside Bangalore.'),
      () => fallBack('Location was not shared.'),
      { timeout: 10000 });
  }

  function option(label, className, action) {
    const item = element('li');
    const button = element('button', className, label);
    button.type = 'button';
    button.addEventListener('click', action);
    item.append(button);
    return item;
  }

  function open(typed) {
    const query = typed.trim().toLowerCase();
    const matches = query ? AREAS.filter(([name]) => name.toLowerCase().includes(query)) : POPULAR;
    first = matches[0] ? () => choose(...matches[0]) : null;
    const items = [option('◎ Use my location', 'mine', useMine)];
    items.push(element('li', 'heading', query ? 'Matching areas' : 'Popular in Bangalore'));
    items.push(...matches.map(area => option(area[0], '', () => choose(...area))));
    if (!matches.length) items.push(element('li', 'heading', 'No area by that name'));
    list.replaceChildren(...items);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  input.addEventListener('focus', () => { input.select(); open(''); });
  input.addEventListener('click', () => { if (list.hidden) open(''); });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && first) first();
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
}
