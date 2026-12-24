// Renders the pictures link previews and home screens show for Spingo:
// site/og.png (1200x630) and site/apple-touch-icon.png (180x180), from
// design/og.html. Both are committed, so run this only when the design
// changes:
//
//   node scripts/og.mjs
//
// It drives a local Chrome in headless mode. Set CHROME to its path if it
// is not in the usual macOS place.
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const root = fileURLToPath(new URL("..", import.meta.url));
const source = pathToFileURL(`${root}design/og.html`).href;

function render(out, url, width, height) {
  execFileSync(CHROME, ["--headless", "--hide-scrollbars", "--force-device-scale-factor=1", `--window-size=${width},${height}`, `--screenshot=${root}${out}`, url], { stdio: "ignore" });
  console.log(`wrote ${out}`);
}

render("site/og.png", source, 1200, 630);
render("site/apple-touch-icon.png", `${source}#icon`, 180, 180);
