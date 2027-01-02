/**
 * The shop used as a client on a phone does, at several network speeds: how long until
 * something shows, how long the page is stuck, how much is downloaded, when every picture is in.
 *
 *   node browser/speed.ts [address] [folder for screenshots] [path …]
 */
import { writeFileSync } from 'node:fs';
import { chromium, devices, type Page } from '@playwright/test';

const [base = 'https://staging.forgea-lab.com', shots, ...given] =
  process.argv.slice(2);
const PATHS = given.length
  ? given
  : ['/', '/shop', '/products/logo-light-box', '/products/figure-boy'];

/** Chrome DevTools' own numbers: round trip (ms), kilobits a second, and how slow the phone is. */
const NETWORKS = [
  { name: 'Slow 3G', rtt: 400, down: 400, up: 400, cpu: 4 },
  { name: 'Slow 4G', rtt: 150, down: 1_600, up: 750, cpu: 4 },
  { name: '4G', rtt: 60, down: 9_000, up: 3_000, cpu: 4 },
  { name: 'Wi-Fi', rtt: 10, down: 40_000, up: 15_000, cpu: 4 },
];
const SETTLE_MS = 90_000;

interface Seen {
  fcp: number;
  lcp: number;
  cls: number;
  blocked: number;
}
declare global {
  interface Window {
    seen: Seen;
  }
}

/** Runs in the page before anything else: notes each paint, shift and long task. */
function watch() {
  const seen: Seen = (window.seen = { fcp: 0, lcp: 0, cls: 0, blocked: 0 });
  const on = (type: string, hear: (e: PerformanceEntry) => void) =>
    new PerformanceObserver((l) => l.getEntries().forEach(hear)).observe({
      type,
      buffered: true,
    });
  on('paint', (e) => {
    if (e.name === 'first-contentful-paint') seen.fcp = e.startTime;
  });
  on('largest-contentful-paint', (e) => (seen.lcp = e.startTime));
  on('layout-shift', (e) => {
    const s = e as PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
    };
    if (!s.hadRecentInput) seen.cls += s.value;
  });
  on('longtask', (e) => (seen.blocked += Math.max(0, e.duration - 50)));
}

/** When nothing in view is missing any more (ms): no loading logo, every picture there. */
const settled = (page: Page) =>
  when(
    page,
    () =>
      document.readyState === 'complete' &&
      ![...document.querySelectorAll('#main [data-loop], #main img')].some(
        (e) => {
          const r = e.getBoundingClientRect();
          const inView = r.width > 0 && r.top < innerHeight && r.bottom > 0;
          return inView && !(e instanceof HTMLImageElement && e.complete);
        },
      ),
  );

/** When a product's model can be turned (ms). */
const in3D = (page: Page) =>
  when(page, () => !document.body.innerText.includes('Loading 3D view'));

const when = (page: Page, done: () => boolean) =>
  page
    .waitForFunction(done, undefined, { timeout: SETTLE_MS, polling: 100 })
    .then(() => page.evaluate(() => performance.now()))
    .catch(() => NaN);

const browser = await chromium.launch({ channel: 'chrome' });
const rows: Record<string, string | number>[] = [];

/** Every page at one speed, one after another. */
async function visit(net: (typeof NETWORKS)[number]): Promise<void> {
  for (const path of PATHS) {
    const context = await browser.newContext({
      ...devices['Pixel 7'],
      colorScheme: 'light',
    });
    const page = await context.newPage();
    await page.addInitScript(watch);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: net.rtt,
      downloadThroughput: (net.down * 1000) / 8,
      uploadThroughput: (net.up * 1000) / 8,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: net.cpu });
    let bytes = 0;
    let requests = 0;
    cdp.on('Network.loadingFinished', (e) => {
      bytes += e.encodedDataLength;
      requests++;
    });
    await page.goto(base + path, { waitUntil: 'commit', timeout: SETTLE_MS });
    const ready = await settled(page);
    const turns = await in3D(page);
    await page.waitForTimeout(1500);
    const first = await page.evaluate(() => ({ ...window.seen }));
    const firstBytes = bytes;
    const name = `${net.name}${path}`.replace(/[^a-z0-9]+/gi, '-');
    if (shots) await page.screenshot({ path: `${shots}/${name}-top.png` });
    // Then down the whole page, as a thumb does.
    const height = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < height; y += 700) {
      await page.evaluate((to) => scrollTo(0, to), y);
      await page.waitForTimeout(250);
    }
    await settled(page);
    const all = await page.evaluate(() => ({ ...window.seen }));
    if (shots)
      await page.screenshot({
        path: `${shots}/${name}-full.png`,
        fullPage: true,
      });
    rows.push({
      net: net.name,
      path,
      fcp: Math.round(first.fcp),
      lcp: Math.round(first.lcp),
      ready: Math.round(ready),
      turns: Math.round(turns),
      blocked: Math.round(first.blocked),
      blockedAll: Math.round(all.blocked),
      cls: +all.cls.toFixed(3),
      firstKB: Math.round(firstBytes / 1024),
      allKB: Math.round(bytes / 1024),
      requests,
    });
    console.log(JSON.stringify(rows.at(-1)));
    await context.close();
  }
}

// A slow line mostly waits, so it shares the computer with a fast one.
const [slow3G, slow4G, fast4G, wifi] = NETWORKS;
await Promise.all([visit(slow3G!), visit(fast4G!)]);
await Promise.all([visit(slow4G!), visit(wifi!)]);
await browser.close();
console.table(rows);
if (shots) writeFileSync(`${shots}/speed.json`, JSON.stringify(rows, null, 1));
