# Frames at 400 % (comment 18)

`measure.mjs` opens the studio on the kit's test site, zooms with the real Ctrl+wheel onto the home page's title in
its 390 × 844 frame until 400 %, waits until the view is still, crops 360 × 200 screen pixels of the title inside the
canvas, and takes the same page coordinates from Chromium's own drawing of the page at deviceScaleFactor 4. The score
is the Tenengrad sharpness (mean squared Sobel gradient over the squared luminance range) as a share of the
reference's.

| | software raster (the cloud's default) | GPU raster forced (`--enable-gpu-rasterization`) |
|---|---|---|
| round 2 (v0.2.1) | 100.0 % (`round2.txt`) | 100.0 % (`round2-gpu.txt`) |
| round 3 (canvas branch) | 100.0 % (`round3.txt`) | 100.0 % (`round3-gpu.txt`) |

**The cloud cannot reproduce the pixelation Tim saw.** In headless Chromium here, a live frame is redrawn at the zoom
it is seen at in both rounds. What differs, and what matters on a Mac with GPU compositing: round 2 kept the canvas's
world on its own compositor layer for good (`.world { will-change: transform }`), and Chromium rasterises such a
layer at the scale it had when it was made, so zooming in from a fitted board magnifies an old raster. Round 3 makes
the layer only while the view moves (`.world.moving`, removed 180 ms after the last change), so once still the frames
are drawn again at the zoom they are seen at. Every frame in view at least 56 px wide is a live page (up to 36), not a
picture. Whether this is sharp on Tim's Mac is his to see (the command block's step for 18).
