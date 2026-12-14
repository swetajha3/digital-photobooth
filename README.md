# digital-photobooth

To turn pictures into memories with frames and cute filters.

## Features

- Live camera preview (mirrored selfie view, can be toggled off)
- Strip layouts: 2, 3 or 4 frames, or a 6-frame 2×3 grid
- Countdown timer per shot: 3s, 5s or 10s, with on-screen flash and shutter sound
- Booth specials with real print effects: Booth B&W (grain + vignette), Flash (on-camera flash hotspot), Vintage (faded chemicals, dust and scratches), Light Leak and Instant
- Classic film stocks: Original, Noir, Warm Film, Faded, Sepia, Soft, Vivid
- Change the filter after shooting, choose the strip colour, write your own caption and print the date
- Download the photostrip as a PNG, or share it straight from your phone
- Retake or start a new strip at any time
- Keyboard: press <kbd>Space</kbd> in the booth to start shooting

## Running it

Open `index.html` in a modern browser. Camera access needs a secure context,
so if the camera won't start, serve the folder locally, for example:

```
npx serve .
```

and open the `localhost` URL it prints.
