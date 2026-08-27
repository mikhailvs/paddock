# paddock

Blank-canvas property sketching in local metres. No basemap. Points come from standing there.

Accuracy shown is `max(best device fix, observed scatter)` — an honest GPS radius, not survey accuracy. Averaging phone GPS buys little; standing longer mostly just shows you the scatter.

Accuracy shown is `max(best device fix, observed scatter)` — an honest GPS radius, not survey accuracy. Averaging phone GPS buys little; standing longer mostly just shows you the scatter.

Serve over HTTPS (geolocation requires it), e.g. `npx serve .` on LAN + phone, or any static host. Add to home screen for offline use.

- **Mark** starts collecting GPS fixes; red dots show the scatter, the ring shrinks as the estimate settles. Tap **Place** when happy (needs ≥3 fixes), ✕ to abort.(needs ≥3 fixes), ✕ to abort.
- First Place sets the origin. Menu → Set X axis, then Mark/Place along your fence.
- Keep marking to draw a line; **Close** makes it a polygon, **Done** finishes (one point = marker). Features auto-name.. Features auto-name; layers via ☰..
- Drag to pan, pinch/wheel to zoom, double-tap to centre on me.
- Tap any point to rename, re-mark it (stand there again), delete it, or move the feature to another layer.
- ☰: pick layer, new/hide layer, undo, export/import GeoJSON (WGS84 — opens in QGIS/Google Earth).

`?sim` in the URL fakes GPS with arrow keys for desktop testing. `node test.mjs` checks the geometry.
