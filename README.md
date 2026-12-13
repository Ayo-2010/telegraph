# Copperwire & Co. — Telegraph Office

A working Morse telegraph desk set in a fictional night wire room. Compose a dispatch, hear it go out over the sounder, and watch it print onto a moving strip of paper tape.

## Screenshots

### Homepage
![Homepage](./assets/screenshots/homepage.png)

### Mobile view
![Mobile view](./assets/screenshots/mobile.png)

## Features

- Text-to-Morse conversion with live character count and estimated transmission time
- Audible Web Audio telegraph beeps, with a speed control from 5 to 30 words per minute
- Stop control for interrupting a transmission
- Moving paper tape that prints dots, dashes and letters as the message is sent
- Manual brass telegraph key: press and hold to sound the line, with dot/dash marks collected below
- Station log of completed transmissions, with timestamps, speed, character counts and per-entry removal
- Incoming wire simulation with printed Morse code, a hand-copy answer field, a first-letter hint, answer reveal and audio playback
- Full A–Z and 0–9 Morse reference chart, with each entry playable
- Station clock and live line status announcements
- localStorage persistence for the station log, speed setting and sound preference
- Responsive layout, keyboard-operable controls, visible focus states and reduced-motion support

## Files

- `index.html` — page structure and content
- `styles.css` — visual design, paper textures and responsive layout
- `app.js` — Morse conversion, audio, tape, receiving, log and localStorage behavior
- `README.md` — this file

## Running it

There is no build step and nothing to install. Open `index.html` in a browser, or serve the folder with any static file server.

Live demo: https://ayo-2010.github.io/telegraph/
