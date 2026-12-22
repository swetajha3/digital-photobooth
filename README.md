# Snapsy Photobooth

Pose. Capture. Repeat. A cute, hand-drawn photobooth that runs in your browser.

**▶ Try it live: [swetajha3.github.io/digital-photobooth](https://swetajha3.github.io/digital-photobooth/)**

Works on desktop and mobile. Allow camera access when your browser asks, or upload photos instead.

## Features

- **10 starter templates**: Christmas Tree, Wild Strip (leopard), Sunny Clothesline, Fridge Door, Wanted Poster, Lace & Ribbon, Star Camera, Chat Bubbles, Party Grid and Film Roll, in a swipeable 3-up carousel (arrow keys work too)
- **Build your own** strip: Solo, Duo, Trio or Quad layout, 18 frame colours, plus HSL sliders for any colour
- **Capture**: mirrored live camera, 3 / 5 / 10 second countdown, white flash and shutter sound, auto mode that takes every photo in a row
- **Live filters**: Natural, B&W, Warm, Cool, Vintage, Soft glow (the saved photo matches the preview)
- Tap any slot to retake just that photo, or upload photos from your device
- **Decorate**: drag, resize and spin stickers (stars, hearts, bows, sparkles and more), edit the text stamp, add today's date
- **Download** a high-resolution PNG (2× the template size), or **Share** it via the Web Share API on phones
- Shareable template links, e.g. `?template=christmas-tree`
- Keyboard friendly with pink focus rings, and respects reduced-motion settings
- Private: everything happens on your device and photos are never uploaded

## Adding a template

Templates are plain data in [`templates.js`](templates.js). Push a new object onto `TEMPLATES` with an
`id`, `name`, `width` / `height`, a background SVG (`bg`), an optional `overlay` SVG drawn above the
photos, and a list of `slots` (`x`, `y`, `w`, `h`, `rotation`, plus optional `shape`, `radius`, `border`).
A `stamp` says where the caption and date go. It shows up in the carousel automatically.

## Running it

The easiest way is the [live site](https://swetajha3.github.io/digital-photobooth/), deployed with
GitHub Pages from the `main` branch (every push to `main` updates it).

To run it locally, open `index.html` in a modern browser. Camera access needs a secure context,
so if the camera won't start, serve the folder locally, for example:

```
npx serve .
```

and open the `localhost` URL it prints.
