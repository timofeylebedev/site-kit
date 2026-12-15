# The canvas builder's evidence (round 3)

Each result names the kit commit it was taken with. The qq runs used qq's dev server with qq's
`node_modules/site-kit` linked to the canvas worktree at that commit (never qq's installed kit).

- `hovercheck-qq.txt`: the studio's hover check on qq, all 21 pages at the adapter's 9 screens (189 frames), kit
  085fa5e: 0 failures; one line per page and screen, with the totals.
- `hovercheck-qq-catalog-390x844.json`: qq's catalog at 390 × 844, kit 2960376 (the check that lists what it sets
  aside): 0 failures; `results[0].unreachable` names the 129 elements no point reaches (each with its key, the element
  over it and why; counted by what lies over them: 44 under `select.buy__select`, 44 under `svg.buy__chevron`, 24 under
  `svg.i-on`, 8 under `a.tabbar__item`, 4 under `nav.tabbar`, 3 under an `svg`, 1 under `div.nav__in`, 1 under
  `a.footer__soc`). It replaces `round3/evidence/panels/hovercheck-r3-qq-catalog-390x844.json` (commit 3adc862), a failing run
  (hover 304/1205) taken against qq's installed round-2 kit, not round 3.
- `hovercheck-qq-home-why.txt`: why qq's home failed before 2b36659 (the old check's run on the canvas branch before 74b6aa1, with the vw/vh work not yet committed; the new check's at
  the tree committed as 2b36659; 844×390, 768×1024, 390×844):
  the points were stale (the reel's cards rose, the wall turned a photo over), the picker was right.
- `hovercheck-fixture.txt`: the test site's about page that moves by itself, with the check before 2b36659 (fails) and
  after (passes): the tree committed as 2b36659 (the fixture's case itself added in 085fa5e).
- `hovercheck-stretched-link-red-green.txt`: the test site's home (qq's card: a stretched link, a row, a badge), green
  at 2960376 and red with the round-2 picker (pick.js's style emptied).
