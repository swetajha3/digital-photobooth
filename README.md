# digital-photobooth

To turn pictures into memories with frames and cute filters.

**▶ Try it live: [swetajha3.github.io/digital-photobooth](https://swetajha3.github.io/digital-photobooth/)**

Works on desktop and mobile — just allow camera access when your browser asks.

## Features

- Live camera preview (mirrored selfie view, can be toggled off)
- Vintage instant-camera booth: ivory camera body, tactile shutter button, flash window, shutter click and print-eject whirr
- Every shot ejects as an instant print that develops in front of you, from murky chemistry to full colour
- "Finish & Print" sends you to a darkroom where your own frames develop from negatives, then a vintage booth printer feeds out your full-resolution instant-style photo strip, ready to download
- Retro scrapbook look throughout: ransom-note headings made of cut-out letters and magazine-style clippings around the pages
- Magazine cutout stickers: drop words, halftone stars, hearts and starbursts onto your strip, drag, rotate and resize them; they're glued into the download
- Scrapbook of every print taken this session, taped onto a page, each downloadable as a framed instant print
- Strip layouts: 2, 3 or 4 frames, or a 6-frame 2×3 grid
- Countdown timer per shot: 3s, 5s or 10s, with on-screen flash and shutter sound
- Booth specials with real print effects: Booth B&W (grain + vignette), Flash (on-camera flash hotspot), Vintage (faded chemicals, dust and scratches), Light Leak and Instant
- Classic film stocks: Original, Noir, Warm Film, Faded, Sepia, Soft, Vivid
- Change the filter after shooting, choose the strip colour, write your own caption and print the date
- Download the photostrip as a PNG, or share it straight from your phone
- Retake or start a new strip at any time
- Keyboard: press <kbd>Space</kbd> in the booth to start shooting

## Running it

The easiest way is the [live site](https://swetajha3.github.io/digital-photobooth/), deployed with
GitHub Pages from the `main` branch (every push to `main` updates it).

To run it locally, open `index.html` in a modern browser. Camera access needs a secure context,
so if the camera won't start, serve the folder locally, for example:

```
npx serve .
```

and open the `localhost` URL it prints.
