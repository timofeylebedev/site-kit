// Loaded into each of the studio's frames: tells the dev server this page is a studio frame, so a stylesheet whose new
// values the studio sets in the frame itself is not sent to it (every other page of the site still gets Vite's update).
import { createHotContext } from "/@vite/client";
createHotContext("/__site-kit-studio-frame").send("site-kit:studio-frame", {});
