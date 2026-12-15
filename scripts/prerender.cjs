#!/usr/bin/env node
// Writes the upcoming concerts into the static HTML of index.html, so search engines
// see them without running JavaScript, and a copy of concerts.json, so the page shows
// the next concert at once. When that changes index.html, sitemap.xml gets today's date.
//
// It opens the real page in a headless browser and takes the concerts' structured data
// (MusicEvent) that the page itself builds from concerts.json, so the logic lives in one place.
//
// Run from the repository root after changing concerts.json:  node scripts/prerender.cjs
// Needs Playwright with Chromium (npm i -g playwright && npx playwright install chromium).

const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const SITEMAP = path.join(ROOT, 'sitemap.xml');
const TZ = 'Europe/Copenhagen';

const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.json':'application/json',
  '.jpg':'image/jpeg', '.png':'image/png', '.svg':'image/svg+xml', '.xml':'application/xml', '.txt':'text/plain' };

function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function when(startDate) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(startDate);
  const d = new Date(dateOnly ? `${startDate}T12:00:00Z` : startDate);
  const date = new Intl.DateTimeFormat('da-DK', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  if (dateOnly) return date;
  const time = new Intl.DateTimeFormat('da-DK', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).replace('.', ':');
  return `${date} kl. ${time}`;
}

function concertList(events) {
  if (!events.length) return '    <p>Der er ingen annoncerede koncerter lige nu. Følg med på Instagram og Facebook.</p>';
  const items = events.map(ev => {
    const name = ev.name.replace(/ – Kammerkoret Richters Skala$/, '');
    const a = ev.location?.address || {};
    const place = [ev.location?.name, a.streetAddress, [a.postalCode, a.addressLocality].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const link = ev.offers?.url && !ev.offers.url.includes('richtersskala.dk') ? ` <a href="${esc(ev.offers.url)}">Køb billet</a>` : '';
    return `      <li><strong>${esc(name)}</strong> – ${esc(when(ev.startDate))}, ${esc(place)}.${link}</li>`;
  });
  return `    <ul>\n${items.join('\n')}\n    </ul>`;
}

function replaceOnce(text, re, replacement, what) {
  if (!re.test(text)) throw new Error(`Fandt ikke ${what} i index.html`);
  return text.replace(re, () => replacement);
}

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ timezoneId: TZ, locale: 'da-DK' });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('events-jsonld')?.textContent.includes('@graph'));
    const data = JSON.parse(await page.$eval('#events-jsonld', el => el.textContent));

    let html = fs.readFileSync(INDEX, 'utf8');
    const json = JSON.stringify(data).replace(/</g, '\\u003c');  // never close the <script> early
    html = replaceOnce(html, /<script type="application\/ld\+json" id="events-jsonld">[\s\S]*?<\/script>/,
      `<script type="application/ld+json" id="events-jsonld">${json}</script>`, 'events-jsonld');
    const concerts = JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'concerts.json'), 'utf8'))).replace(/</g, '\\u003c');
    html = replaceOnce(html, /<script type="application\/json" id="concerts-data">[\s\S]*?<\/script>/,
      `<script type="application/json" id="concerts-data">${concerts}</script>`, 'concerts-data');
    html = replaceOnce(html, /(<!-- koncerter:start[^>]*-->)[\s\S]*?(\n\s*<!-- koncerter:end -->)/,
      `<!-- koncerter:start (skrevet af scripts/prerender.cjs) -->\n${concertList(data['@graph'])}\n    <!-- koncerter:end -->`,
      'koncerter:start/end');
    const n = data['@graph'].length;
    if (html === fs.readFileSync(INDEX, 'utf8')) {
      console.log(`${n} kommende koncert(er); index.html var allerede opdateret.`);
      return;
    }
    fs.writeFileSync(INDEX, html);

    // Only a real change moves lastmod, so the daily run does not commit for nothing
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
    fs.writeFileSync(SITEMAP, fs.readFileSync(SITEMAP, 'utf8').replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${today}</lastmod>`));
    console.log(`${n} kommende koncert(er) skrevet til index.html; sitemap.xml lastmod = ${today}`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch(err => { console.error(err.message); process.exit(1); });
