# Accessible 3D Poster Session (three.js)

Six posters (one currently hidden due to same context but presented in 2 conferences) stand in a semicircle in a 3D room. Visitors pick a poster from a large list
(or click it in the 3D view). The camera moves to it and the poster opens full screen, where it can be zoomed.

## Files

```
index.html   page structure
style.css    styles (large text, high-contrast mode)
main.js      three.js scene, poster list and large view
posters.js   ← your poster titles, authors, summaries and image paths
posters/     ← put your poster images here (create the folder)
```

## Add your posters

1. Export each poster as a PNG or JPG, portrait, about 2000–3000 px tall.
2. Put the images in a `posters/` folder.
3. In `posters.js`, set `image: 'posters/poster-1.png'` and write a short `alt` description.
4. Optional: set `pdf: 'posters/poster-1.pdf'` to link to an accessible (tagged) PDF.

If `image` is `null`, a placeholder poster is drawn from the title and summary.

## Run it locally

ES modules need a local web server (opening the file directly won't work):

```bash
python3 -m http.server 8000

# then open http://localhost:8000
```

## Publish on GitHub Pages

1. Push these files to the root of a GitHub repository.
2. Go to **Settings → Pages**, choose **Deploy from a branch**, then select `main` and `/ (root)`.
3. Your site will be at `https://<your-username>.github.io/<repo-name>/`.

three.js loads from the jsDelivr CDN through the import map in `index.html`, so you don't need a build step.

## Accessibility features

- **A real list of buttons is the main way to choose a poster.** It works with a keyboard, screen readers and switch access. Arrow keys, Home and End move through the list.
- **The large view is a full-screen dialog.** Focus moves to the poster title and Esc closes the dialog. After closing, focus goes back to the poster's button in the list.
- **The summary is real text** next to the image, so it can be read aloud and resized.
- **Read summary aloud:** a button in the large view reads the title, authors and summary using the browser's built-in speech (no internet service). Visitors can choose Slow, Normal or Fast, and the choice is remembered. Reading stops when the poster changes or the view closes. The button is hidden in browsers that can't speak.
- **Zoom** goes from 100% to 400%. Visitors can use the buttons, the `+` `−` `0` keys, double-click, Ctrl + scroll, drag with the mouse, or arrow keys and touch scrolling.
- **Display options** (remembered per browser):
  - Extra-large text
  - High contrast (the OS "more contrast" setting turns it on automatically)
  - Reduce motion (the OS setting turns it on automatically). The camera jumps instead of flying.
- **Built for low vision:** large base text, 48 px+ touch targets, thick focus outlines, and unlit poster surfaces so posters are always fully bright.
- **Screen reader announcements** for zoom level and poster changes.
- **Works without 3D:** if WebGL isn't available, the 3D view is replaced by a message and every poster still opens from the list.

## Changing the layout

At the top of the scene section in `main.js`:

- `RADIUS`: how far the posters are from the centre
- `ARC`: how wide the semicircle is
- `W`: poster size
- `CY`: poster height above the floor

You can add or remove entries in `posters.js` and the layout adjusts to fit.
