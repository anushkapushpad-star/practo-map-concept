// Mobile only: the card for one doctor that slides up from the bottom after a tap on a marker.
// It does the job of the hover card on the web, and holds the buttons for that doctor.
function createDoctorSheet({ onClinic, onRoute, onClose }) {
  const sheet = $('doctor-sheet');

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
    const handle = button('handle', '', onClose);
    handle.setAttribute('aria-label', 'Back to the doctor list');
    let startY = null;
    handle.addEventListener('pointerdown', event => {
      startY = event.clientY;
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
      if (startY !== null) sheet.style.translate = `0 ${Math.max(0, event.clientY - startY) / appScale()}px`;
    });
    for (const type of ['pointerup', 'pointercancel']) {
      handle.addEventListener(type, () => {
        startY = null;
        sheet.style.translate = '';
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
      element('div', 'fee', `₹${fee} Consultation fee at clinic`)
    );
    if (!several) body.append(element('div', place.open ? 'next today' : 'next', slot ? `Next available: ${longDay(slot)}, ${slot.time}` : 'No slots this week'));

    const actions = element('div', 'card-actions');
    actions.append(
      button('btn secondary', 'Directions', () => onRoute(clinic)),
      button('btn', 'Book Clinic Visit', () => showMessage('Booking is built in a later stage.', 3))
    );
    body.append(actions);
    sheet.replaceChildren(handle, body);
    sheet.hidden = false;
  }

  return { open, close: () => { sheet.hidden = true; } };
}
