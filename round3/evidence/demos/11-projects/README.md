# Demo 11: switching projects (comment 19)

qq's studio (kit 2494be8, port 5391, Chromium at deviceScaleFactor 2, 1440 × 900) and a second site: a copy of the
kit's test site («Studio fixture»), made by the test harness's `makeSite()`, with no server of its own running. The
script is `demo11.mjs` beside this file; every step goes through the studio's own controls.

1. `1-menu-qq-alone.png`: the site's name in the top bar is the project menu; only QQ Coffee is on the list.
2. `2-add-a-site.png`: «Add a site…», the studio's own dialog: the second site's folder and the name «Test site».
3. `3-added.png`: added (the toast says to choose it from the menu).
4. `4-menu-two-sites.png`: QQ Coffee ticked, «Test site — starts its studio».
5. `5-test-site-studio.png`: choosing it started that site's own studio (`site-kit studio start`, detached, on 5173:
   no server was started by hand) and the page moved there: «Studio fixture», its own layers, components and frames.
   From the click to the new studio: 2 s on this machine (a small site; qq takes longer).
6. `6-menu-from-test-site.png`: its project menu lists the same two sites.
7. `7-back-to-qq.png`: choosing QQ Coffee went back to qq's studio, still running on 5391.

Undone afterwards: the test site's studio stopped (by its process group), the site taken off the list
(`POST projects/remove`; `~/.site-kit/studio/projects.json` holds only QQ Coffee again), its copy deleted.
