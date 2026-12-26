# Practo map concept

A class project that explores adding a map to the step where people look for a doctor.
It shows which doctors are nearby, when they are next free, how patients rate them and how long it takes to get there.

**This is a student concept. It is not made by, or connected to, Practo.** The Practo name and logo belong to Practo and are used here only to show the idea in context.

- All doctors, clinics, ratings, fees and time slots are made up. No real appointment can be booked.
- Travel times by bike, auto, metro and on foot are estimates from assumed average speeds. They are not live. The metro covers the Purple, Green and Yellow lines, with stations from OpenStreetMap (December 2026).
- Drawing a route sends the starting point to the routing service named below. With "Use my location", that is your real location.

## Try it

- Switch between the **Mobile** and **Web** versions at the top right.
- Tap a marker to see the doctor. For the route, tap it again (web) or tap **Directions** (mobile).
- Tap **Compare** and tick doctors to see only those on the map.

## Built with

- [MapLibre GL JS](https://maplibre.org/) for the map
- [OpenFreeMap](https://openfreemap.org/) map style, with data from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- [FOSSGIS routing service](https://routing.openstreetmap.de/) for routes
- [Lato](https://fonts.google.com/specimen/Lato) typeface
