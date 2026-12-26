// Mobile only: the card for one doctor that slides up from the bottom after a tap on a marker.
// It does the job of the hover card on the web, and holds the buttons for that doctor.
function createDoctorSheet({ onClinic, onRoute, onClose }) {
  const sheet = $('doctor-sheet');
  let shown = null;

  function button(className, text, onClick) {
    const node = element('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  function open(doctor, clinicId) {
    const place = doctor.places.find(p => p.clinic.id === clinicId);
    const { clinic, slot, trip, fee } = place;

    // Pulling the handle down, tapping it, or the × brings the list back.
    let pulled = 0;
    const handle = button('handle', '', () => { if (pulled < 5) onClose(); });     // a pull is dealt with below
    handle.setAttribute('aria-label', 'Back to the doctor list');
    let startY = null;
    let startedAt = 0;
    handle.addEventListener('pointerdown', event => {
      startY = event.clientY;
      pulled = 0;
      startedAt = performance.now();
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
      if (startY === null) return;
      pulled = Math.max(0, event.clientY - startY) / appScale();
      sheet.classList.add('dragging');
      sheet.style.translate = `0 ${pulled}px`;
    });
    for (const type of ['pointerup', 'pointercancel']) {
      handle.addEventListener(type, () => {
        if (startY === null) return;
        const speed = pulled / (performance.now() - startedAt);
        startY = null;
        sheet.classList.remove('dragging');
        sheet.style.translate = '';
        // Far or fast enough closes it from where it was let go; a short pull settles back.
        if (type === 'pointerup' && pulled > 24 && (pulled > sheet.offsetHeight / 4 || speed > 0.4)) onClose();
      });
    }

    const close = button('close', '×', onClose);
    close.setAttribute('aria-label', 'Close');
    const who = element('div', 'who');
    who.append(
      element('div', 'name', doctor.name),
      element('div', 'muted', `${doctor.speciality} · ${doctor.experience} years experience`),
      scoreRow(doctor)
    );
    const head = element('div', 'card-head');
    head.append(element('div', 'avatar', initialsOf(doctor)), who, close);
    const body = element('div', 'doctor-body');
    body.append(head);

    // One button for each clinic, by its next free time.
    const several = doctor.places.length > 1;
    if (several) {
      const row = element('div', 'times');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', 'Clinics by next free time');
      const soonest = [...doctor.places].sort((a, b) => (a.slot?.order ?? Infinity) - (b.slot?.order ?? Infinity));
      for (const p of soonest) {
        const today = p.slot?.offset === 0;
        const time = button('time', today ? `${p.slot.time} today` : shortTime(p.slot), () => onClinic(p.clinic));
        time.setAttribute('aria-pressed', String(p === place));
        time.setAttribute('aria-label', `${time.textContent}, ${p.clinic.name}`);
        row.append(time);
      }
      body.append(row);
    }
    body.append(
      element('div', 'clinic', clinic.name),
      element('div', 'muted', `${clinic.area} · ${trip.km.toFixed(1)} km · about ${trip.minutes} min`),
      feeLine(fee)
    );
    if (!several) body.append(element('div', place.open ? 'next today' : 'next', slot ? `Next available: ${longDay(slot)}, ${slot.time}` : 'No slots this week'));

    const actions = element('div', 'card-actions');
    actions.append(
      button('btn secondary', 'Directions', () => onRoute(clinic)),
      button('btn', 'Book Clinic Visit', () => showMessage('Booking is built in a later stage.', 3))
    );
    body.append(actions);
    const switched = !sheet.hidden && shown?.doctor === doctor && shown.clinicId !== clinicId;
    shown = { doctor, clinicId };
    sheet.replaceChildren(handle, body);
    if (switched) for (const node of body.querySelectorAll('.time[aria-pressed="true"], .doctor-body > .clinic, .doctor-body > .muted, .doctor-body > .fee')) fadeIn(node);
    sheet.hidden = false;
  }

  return { open, close: () => { sheet.hidden = true; } };
}
