// Quick filters over the map, and the "All filters" panel.
const NO_FILTERS = { time: 'any', day: 0, part: 'any', experience: 0, eta: 0, gender: 'any', fee: 'any', stories: 0, distance: 0, sort: 'soonest' };

const PARTS = { any: [0, 1440], morning: [360, 720], afternoon: [720, 1020], evening: [1020, 1320] };
const FEES = { any: () => true, low: fee => fee <= 500, 500: fee => fee > 500, 1000: fee => fee > 1000, 2000: fee => fee > 2000 };

const OPTIONS = {
  time: [['any', 'Any time'], ['4h', 'Next 4 hours'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next 7 days'], ['pick', 'Pick day and time']],
  part: [['any', 'Any hour'], ['morning', 'Morning 6–12'], ['afternoon', 'Afternoon 12–5'], ['evening', 'Evening 5–10']],
  experience: [[0, 'Any'], [5, '5+ years'], [10, '10+ years'], [15, '15+ years'], [20, '20+ years']],
  eta: [[0, 'Any'], [10, 'Under 10 min'], [20, 'Under 20 min'], [30, 'Under 30 min']],
  gender: [['any', 'Any'], ['Female', 'Female'], ['Male', 'Male']],
  fee: [['any', 'Any'], ['low', '₹0–500'], ['500', 'Above ₹500'], ['1000', 'Above ₹1,000'], ['2000', 'Above ₹2,000']],
  stories: [[0, 'Any'], [30, '30+'], [200, '200+']],
  distance: [[0, 'Any'], [2, 'Under 2 km'], [5, 'Under 5 km'], [10, 'Under 10 km']],
  sort: [['soonest', 'Soonest available'], ['nearest', 'Nearest'], ['ratings', 'Most patient ratings'], ['experience', 'Most experienced'], ['fee', 'Lowest fee']]
};

const QUICK = [['time', 'Time'], ['experience', 'Experience'], ['eta', 'ETA']];
const CATEGORIES = [['sort', 'Sort by'], ['time', 'Time'], ['eta', 'ETA'], ['gender', 'Gender'], ['experience', 'Experience'], ['fee', 'Fees'], ['stories', 'Patient stories'], ['distance', 'Distance']];

const dayName = offset => {
  if (offset < 2) return offset ? 'Tomorrow' : 'Today';
  return DAY_NAMES[(indiaNow().getUTCDay() + offset) % 7];
};

// The days and hours a time choice allows, or null for "Any time".
function timeWindow(filters, now) {
  const { time, day, part } = filters;
  if (time === '4h') return { first: 0, last: 1, from: 0, to: 1440, latest: now.getUTCHours() * 60 + now.getUTCMinutes() + 240 };
  if (time === 'today') return { first: 0, last: 0, from: 0, to: 1440 };
  if (time === 'tomorrow') return { first: 1, last: 1, from: 0, to: 1440 };
  if (time === 'week') return { first: 0, last: 6, from: 0, to: 1440 };
  if (time === 'pick') return { first: day, last: day, from: PARTS[part][0], to: PARTS[part][1] };
  return null;
}

// The chosen value in words, for example "Today" or "10+ years".
function choiceLabel(key, filters) {
  if (key === 'time' && filters.time === 'pick') {
    const part = filters.part === 'any' ? '' : `, ${filters.part}`;
    return `${dayName(filters.day)}${part}`;
  }
  return OPTIONS[key].find(([value]) => value === filters[key])[1];
}

const isSet = (key, filters) => filters[key] !== NO_FILTERS[key];

function pillRow(key, filters, choose, options = OPTIONS[key]) {
  const row = element('div', 'pills');
  for (const [value, label] of options) {
    const pill = element('button', 'pill', label);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String(filters[key] === value));
    pill.addEventListener('click', () => choose(key, value));
    row.append(pill);
  }
  return row;
}

// Pills for one filter; "Pick day and time" opens two more rows.
function choices(key, filters, choose) {
  const box = element('div');
  box.append(pillRow(key, filters, choose));
  if (key === 'time' && filters.time === 'pick') {
    const days = [0, 1, 2, 3, 4, 5, 6].map(offset => [offset, dayName(offset)]);
    box.append(element('div', 'sub', 'Day'), pillRow('day', filters, choose, days));
    box.append(element('div', 'sub', 'Time of day'), pillRow('part', filters, choose));
  }
  return box;
}

function createFilters(onChange) {
  let filters = { ...NO_FILTERS };
  let draft = null;           // choices in "All filters" that are not applied yet
  let openKey = null;         // which quick menu is open
  let category = 'sort';

  const bar = $('filters');
  const menu = $('menu');
  const sheet = $('all-filters');

  function commit(next) {
    filters = next;
    drawBar();
    onChange(filters);
  }

  function chip(label, active, action) {
    const button = element('button', active ? 'chip active' : 'chip', label);
    button.type = 'button';
    button.addEventListener('click', event => {
      event.stopPropagation();
      action(button);
    });
    return button;
  }

  function drawBar() {
    const quick = QUICK.map(([key, label]) => {
      const button = chip(`${isSet(key, filters) ? choiceLabel(key, filters) : label}`, isSet(key, filters), () => toggleMenu(key));
      button.insertAdjacentHTML('beforeend', '<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
      button.dataset.key = key;
      return button;
    });
    const count = CATEGORIES.filter(([key]) => isSet(key, filters)).length;
    quick.push(chip(count ? `All filters (${count})` : 'All filters', count > 0, openSheet));
    quick[quick.length - 1].classList.add('plain', 'with-icon');
    quick[quick.length - 1].insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h9M18 7h3M3 17h3M12 17h9"/><circle cx="15" cy="7" r="3"/><circle cx="9" cy="17" r="3"/></svg>');
    if (Object.keys(NO_FILTERS).some(key => isSet(key, filters))) {
      quick.push(chip(isPhone() ? 'Clear all' : 'Reset Filters', false, () => {
        closeMenu();
        closeSheet();
        commit({ ...NO_FILTERS });
      }));
      quick[quick.length - 1].classList.add('plain', 'reset');
    }
    bar.replaceChildren(...quick);
  }

  function drawMenu() {
    menu.replaceChildren(choices(openKey, filters, (key, value) => {
      commit({ ...filters, [key]: value });
      if (key === openKey && value !== 'pick') closeMenu();
      else drawMenu();
    }));
    const button = bar.querySelector(`[data-key="${openKey}"]`);
    menu.hidden = false;
    const left = button.offsetLeft - bar.scrollLeft;
    menu.style.left = `${Math.max(8, Math.min(left, bar.parentElement.clientWidth - menu.offsetWidth - 8))}px`;
  }

  function toggleMenu(key) {
    if (openKey === key) return closeMenu();
    closeSheet();
    openKey = key;
    drawMenu();
  }

  function closeMenu() {
    openKey = null;
    menu.hidden = true;
  }

  function drawSheet() {
    const head = element('div', 'sheet-head');
    const close = element('button', 'close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close filters');
    close.addEventListener('click', closeSheet);
    head.append(element('h2', '', 'Filters'), close);

    const rail = element('div', 'rail');
    for (const [key, label] of CATEGORIES) {
      const tab = element('button', key === category ? 'tab current' : 'tab', label);
      tab.type = 'button';
      if (isSet(key, draft)) tab.append(element('span', 'dot'));
      tab.addEventListener('click', () => { category = key; drawSheet(); });
      rail.append(tab);
    }
    const body = element('div', 'sheet-body');
    body.append(rail, choices(category, draft, (key, value) => {
      draft = { ...draft, [key]: value };
      drawSheet();
    }));

    const foot = element('div', 'sheet-foot');
    const clear = element('button', 'clear', 'Clear All');
    const apply = element('button', 'btn', 'Apply');
    clear.type = apply.type = 'button';
    clear.addEventListener('click', () => { draft = { ...NO_FILTERS }; drawSheet(); });
    apply.addEventListener('click', () => {
      const next = draft;
      closeSheet();
      commit(next);
    });
    foot.append(clear, apply);
    sheet.replaceChildren(head, body, foot);
  }

  function openSheet() {
    setCollapsed(false);     // on web the filters open inside the side panel
    closeMenu();
    draft = { ...filters };
    drawSheet();
    sheet.hidden = false;
    $('shade').hidden = false;
  }

  function closeSheet() {
    sheet.hidden = true;
    $('shade').hidden = true;
  }

  menu.addEventListener('click', event => event.stopPropagation());
  $('shade').addEventListener('click', closeSheet);
  document.addEventListener('click', closeMenu);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closeMenu(); closeSheet(); }
  });
  drawBar();

  return {
    current: () => filters,
    clear: () => commit({ ...NO_FILTERS }),
    close: () => { closeMenu(); closeSheet(); drawBar(); }   // redrawn because web and mobile word it differently
  };
}
