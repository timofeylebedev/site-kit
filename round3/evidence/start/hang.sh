#!/bin/bash
# Playwright 1.56 installs Chromium on Node 26 (the round-2 obstacle); its end is written to out/7-hung-install.txt
LAB=/tmp/claude-0/s/288889322930/scratchpad/usedmac
cd $LAB/qq
export PATH=$LAB/node26bin:$PATH PLAYWRIGHT_BROWSERS_PATH=$LAB/registryB PLAYWRIGHT_DOWNLOAD_HOST=http://127.0.0.1:8799 DEBUG=pw:install
{ echo "\$ node -v && npx playwright --version && npx playwright install chromium   ($(date +%T), PLAYWRIGHT_BROWSERS_PATH=registryB)"; node -v; node node_modules/playwright/cli.js --version; } > $LAB/out/7-hung-install.txt
node node_modules/playwright/cli.js install chromium >> $LAB/out/7-hung-install.txt 2>&1
echo "exit $? at $(date +%T)" >> $LAB/out/7-hung-install.txt
