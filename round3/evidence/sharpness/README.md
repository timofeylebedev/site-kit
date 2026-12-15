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

**The way Tim gets there, measured too** (`stepped.mjs`): a Retina screen (deviceScaleFactor 2), the whole board
fitted first (the 390 frame at 16 % in round 2, 28 % in round 3) and drawn for 2.5 s, then the real Ctrl+wheel up to
400 %, scored at once after the last step (moving) and 1.5 s later (still), against Chromium's own drawing at 8×:

| | moving | still |
|---|---|---|
| round 2 (v0.2.1) | 100.0 % | 100.0 % (`round2-stepped.txt`) |
| round 3 (canvas branch) | 100.0 % | 100.0 % (`round3-stepped.txt`) |

**So the cloud cannot reproduce the pixelation Tim saw, by any path tried.** Headless Chromium here draws the
page afresh for every screenshot, so a stale compositor raster never reaches the picture. The result for 18 is
therefore «the likely cause removed, not reproduced here». The likely cause: round 2 kept the canvas's world on its
own compositor layer for good (`.world { will-change: transform }`). Chromium rasterises such a layer at the scale it
had when it was made, so zooming in from a fitted board magnifies an old raster. Round 3 makes the layer only while
the view moves (`.world.moving`). Every change of the view goes through one function (`apply()` in
`studio/app/canvas/engine.js`), which removes the class 180 ms after the last change, so no way of zooming can leave
it on; nothing else in the studio's CSS pins a layer (no `translateZ`, `translate3d`, `backface-visibility` or
`filter`). Once still, the frames are drawn again at the zoom they are seen at. Every frame in view at least 56 px
wide is a live page (up to 36), not a picture. Whether it is sharp on Tim's Mac, and in which browser, is his to see:
the step for 18 in the final report's commands takes 30 seconds.
