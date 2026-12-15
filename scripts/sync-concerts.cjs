#!/usr/bin/env node
// Reads the concert sheet ("Koncert kalender" in Google Sheets) and writes concerts.json.
//
// The sheet must be shared as "Anyone with the link can view"; it is read through its
// CSV export, so no API key is needed. Run from the repository root:
//
//   node scripts/sync-concerts.cjs                 # fetch the sheet
//   node scripts/sync-concerts.cjs --file ark.csv  # use a downloaded CSV instead
//
// Rows that cannot be shown are skipped and listed as warnings. If the sheet cannot be
// read at all, concerts.json is left untouched and the script exits with code 1.
// With SYNC_REPORT=<file> the warnings/error are also written there (Markdown, in Danish),
// for the GitHub Action to put in an issue.

const fs = require('fs');
const path = require('path');

const SHEET_ID = '1E2w7kju5AWI8PF-Xs3PpVoBV6vawBXW9xu40Ym5STZs';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;
const CSV_URL = process.env.SHEET_CSV_URL || `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv`;
const OUT = path.resolve(__dirname, '..', 'concerts.json');

const MONTHS = [null, ['januar','jan'], ['februar','feb'], ['marts','mar'], ['april','apr'], ['maj','maj'], ['juni','jun'],
  ['juli','jul'], ['august','aug'], ['september','sep'], ['oktober','okt'], ['november','nov'], ['december','dec']];

// Header text (lower case) that identifies each column; extra columns are ignored
const COLUMNS = {
  title:       h => h.startsWith('koncert navn') || h === 'titel',
  venue:       h => h.startsWith('sted'),
  address:     h => h.startsWith('adresse'),
  date:        h => h.startsWith('dato'),
  time:        h => h.startsWith('tid'),
  price:       h => h.startsWith('pris'),
  eventLink:   h => h.startsWith('event link') || h.startsWith('eventlink'),
  ticketLink:  h => h.startsWith('billet'),
  description: h => h.startsWith('beskrivelse'),
  soldOut:     h => h.startsWith('udsolgt'),
};

class Fatal extends Error {}

// RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks
function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let quoted = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// 16-06-2026, 16.6.2026, 16/6/2026 or 2026-06-16
function parseDate(s) {
  let m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/);
  let d, mo, y;
  if (m) [, d, mo, y] = m.map(Number);
  else if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, y, mo, d] = m.map(Number);
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { date: `${d}. ${MONTHS[mo][0]} ${y}`, day: String(d), month: `${MONTHS[mo][1]} ${y}` };
}

const TIME_RE = /^(\d{1,2})[:.](\d{2})(?:\s*[–—-]\s*(\d{1,2})[:.](\d{2}))?$/;
const normTime = s => s.replace(/(\d)\.(\d{2})/g, '$1:$2').replace(/\s*[–—-]\s*/, '-');

const EMPTY = new Set(['', '-', '–', 'tba', 'n/a']);
const isEmpty = s => EMPTY.has(s.trim().toLowerCase());

// Drop tracking parameters (utm_*, fbclid, ...) that come along when links are copied from Facebook
function cleanUrl(s) {
  try {
    const u = new URL(s.trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|mc_|rr$|_ga$)/i.test(k)) u.searchParams.delete(k);
    }
    return u.toString();
  } catch { return null; }
}

function convert(rows) {
  const warnings = [];
  if (!rows.length) throw new Fatal('Arket er tomt.');
  const headers = rows[0].map(h => h.trim().toLowerCase());
  const col = {};
  for (const [key, test] of Object.entries(COLUMNS)) {
    const i = headers.findIndex(test);
    if (i >= 0) col[key] = i;
  }
  const missing = ['title', 'venue', 'date'].filter(k => !(k in col));
  if (missing.length) {
    throw new Fatal(`Arket mangler kolonnen/kolonnerne ${missing.map(k => ({ title:'"Koncert navn"', venue:'"Sted"', date:'"Dato"' })[k]).join(', ')} i første række. Fandt: ${rows[0].map(h => `"${h.trim()}"`).join(', ')}.`);
  }

  const concerts = [];
  rows.slice(1).forEach((row, idx) => {
    const line = idx + 2;  // row number as shown in Google Sheets
    const get = k => (k in col && row[col[k]] != null ? row[col[k]] : '').trim();
    if (row.every(c => !c.trim())) return;  // blank row

    let title = get('title');
    const venue = get('venue');
    const label = `Række ${line}${title || venue ? ` (${title || venue})` : ''}`;
    const dateText = get('date');
    if (!dateText) return void warnings.push(`${label}: mangler dato, så koncerten er ikke vist.`);
    const date = parseDate(dateText);
    if (!date) return void warnings.push(`${label}: kan ikke læse datoen "${dateText}" (skriv fx 24-12-2026), så koncerten er ikke vist.`);
    if (!title && !venue) return void warnings.push(`${label}: mangler både koncertnavn og sted, så koncerten er ikke vist.`);
    if (!title) title = venue;
    if (!venue) warnings.push(`${label}: mangler sted.`);

    let time = get('time');
    if (isEmpty(time)) time = 'TBA';
    else if (TIME_RE.test(time)) time = normTime(time);
    else warnings.push(`${label}: kan ikke læse tidspunktet "${time}" (skriv fx 19:30 eller 16:00-17:00). Koncerten er vist uden klokkeslæt.`);

    const links = {};
    for (const k of ['eventLink', 'ticketLink']) {
      const v = get(k);
      if (isEmpty(v)) continue;
      const url = cleanUrl(v);
      if (url) links[k] = url;
      else warnings.push(`${label}: "${v}" er ikke et gyldigt link (skal starte med https://), så det er udeladt.`);
    }

    const price = get('price');
    // Keep the sheet's line breaks (the page shows them); tidy spaces and empty lines
    const description = get('description').split(/\r?\n|\r/).map(l => l.replace(/[ \t]+/g, ' ').trim())
      .join('\n').replace(/\n{3,}/g, '\n\n').trim();
    concerts.push({
      id: concerts.length + 1,
      ...date,
      time,
      title,
      venue,
      address: get('address').replace(/\s+/g, ' '),
      price: isEmpty(price) ? 'TBA' : price,
      ...links,
      description: isEmpty(description) ? '' : description,
      soldOut: /^(ja|x|yes|true|udsolgt)$/i.test(get('soldOut')),
    });
  });

  if (!concerts.length) throw new Fatal('Der blev ikke fundet nogen koncerter i arket.');
  return { concerts, warnings };
}

// One concert per line keeps diffs in git readable
const toJson = list => `[\n${list.map(c => `  ${JSON.stringify(c)}`).join(',\n')}\n]\n`;

async function readSheet() {
  const i = process.argv.indexOf('--file');
  if (i > 0) return fs.readFileSync(process.argv[i + 1], 'utf8');
  let res;
  try {
    res = await fetch(CSV_URL, { redirect: 'follow', headers: { 'User-Agent': 'richtersskala-sync' } });
  } catch (e) {
    throw new Fatal(`Kunne ikke hente arket fra Google (${e.cause?.code || e.message}). Det er formentlig en midlertidig fejl; der prøves igen i morgen.`);
  }
  const text = await res.text();
  if (!res.ok || /^\s*<(!doctype|html)/i.test(text)) {
    const why = res.ok ? 'Google sendte en login-side i stedet for arket' : `Google afviste at udlevere arket (HTTP ${res.status})`;
    throw new Fatal(`${why}. Tjek at arket stadig er delt som "Alle med linket kan se": ${SHEET_URL}`);
  }
  return text;
}

function report(md) {
  if (process.env.SYNC_REPORT) fs.writeFileSync(process.env.SYNC_REPORT, md);
}

(async () => {
  const { concerts, warnings } = convert(parseCsv(await readSheet()));
  const before = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  const after = toJson(concerts);
  if (after !== before) fs.writeFileSync(OUT, after);
  console.log(`${concerts.length} koncert(er) læst fra arket; concerts.json ${after !== before ? 'opdateret' : 'uændret'}.`);
  if (warnings.length) {
    console.log(warnings.map(w => `  ! ${w}`).join('\n'));
    report(`Hjemmesiden er opdateret, men nogle rækker i [koncert-arket](${SHEET_URL}) skal rettes:\n\n${warnings.map(w => `- ${w}`).join('\n')}\n`);
  }
})().catch(err => {
  const msg = err instanceof Fatal ? err.message : `Uventet fejl: ${err.stack || err}`;
  console.error(msg);
  report(`Koncerterne på hjemmesiden kunne ikke opdateres, så siden viser stadig de gamle data.\n\n**Årsag:** ${msg}\n`);
  process.exit(1);
});
