# paddock

Blank-canvas property sketching in local metres. No basemap. Points come from standing there.

Accuracy shown is `max(device-reported accuracy, observed scatter)` — a floor, not survey accuracy; systematic bias (multipath, canopy) is invisible to it. Averaging phone GPS buys little; standing longer mostly just shows you the scatter.

Serve over HTTPS (geolocation requires it), e.g. `npx serve .` on LAN + phone, or any static host. Add to home screen for offline use.

- GPS runs continuously; the HUD says **ready ±x** once you've stood still a few seconds. Then **Mark** places a point in one tap.
- If you've just moved, Mark drops into settle view instead: red dots show the scatter, the ring shrinks. Tap **Place** when happy, ✕ to abort.
- First Place sets the origin. Menu → Set X axis, then Mark/Place along your fence.
- Keep marking to draw a line; **Close** makes it a polygon, **Done** finishes (one point = marker). Features auto-name.
- **Boundary from plat** (☰): set the origin on a corner pin, then type the plat's sides (`N 42 15 30 E 312.40` per line, or `azimuth distance`) — the legal boundary is drawn exactly, with closure error reported. Plat vertices are squares.
- **Calibrate** (☰): mark permanent things (corner pins, house corner) as control points ▲ in their edit sheet. Each session, stand on one, ☰ → Calibrate, tap it: today's GPS offset is applied to everything you mark. Turns ±3 m day-to-day drift into ~1 m repeatability; with RTK it's a sanity check.
- ☰ → Units toggles metres/feet (and ha/acres).
- Drag to pan, pinch/wheel to zoom, double-tap to centre on me.
- **Long-press a point and drag** to adjust it by hand (it snaps gently to nearby points and lines; a blue ring shows when it's snapped), or type E/N in its edit sheet. Adjusted points are drawn hollow so you can tell them from stood-on ones.
- Tap any point, line, or inside an area to rename, style, re-mark a point (stand there again), delete, or move to another layer.
- The colour swatch next to ☰ is the active style (colour, size, opacity) for new features, Paint-style; per-feature via Style… in the edit sheet.
- An area can be made a **hole** (edit sheet → Make hole): drawn white/dashed, subtracted from any area it overlaps (partial overlaps count only the overlap; areas are rasterised, not clipped — error ≪ GPS error). Fully-contained holes export as inner rings. ☰ shows each layer's total area: union of its solids minus all holes.
- Measurements: "Show lengths" on a line/area annotates every side (and the area). "Measure from this point" then tap another point draws a dashed dimension between them.
- ☰: pick layer, new/hide layer, undo, export/import GeoJSON (WGS84 — opens in QGIS/Google Earth).

`?sim` in the URL fakes GPS with arrow keys for desktop testing. `node test.mjs` checks the geometry.
