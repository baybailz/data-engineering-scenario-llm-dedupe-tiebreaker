/* The matching rules, ported to the browser.

   Everything here is a line-for-line port of what the warehouse computes:
   macros/normalize.sql, the scoring and classify in trn_scored_pairs.sql, the
   blocking keys it joins on, and the banding in trn_pair_band.sql. The cutoffs
   are not constants here either: they come from seeds/match_band.csv, which the
   page already publishes in docs/data/bands.json.

   Two things have to stay true or the widget lies:
     * jaroWinkler() must agree with DuckDB's jaro_winkler_similarity. Same
       scaling factor (0.1), same prefix length (4).
     * normalizeCompanyName / normalizeAddress must produce the same strings the
       stage models do, including the alias pass that reads
       seeds/company_name_aliases.csv at runtime.

   No DOM here. slides.js owns the widget; this file is the engine, so it can be
   run outside a browser and checked against the warehouse.  */
'use strict';

(function (root) {

/* ---------- macros/normalize.sql ---------- */

// replace_all(expr, pattern, replacement): DuckDB regexp_replace with 'g'.
const rx = (s, pattern, replacement) => s.replace(new RegExp(pattern, 'g'), replacement);

const NAME_SUFFIXES = ' (incorporated|inc|llc|corporation|corp|company|co|ltd|lp|llp)$';

// The USPS pass, in the order macros/normalize.sql lists it. Order matters:
// a replace consumes the spaces around the token it rewrote, exactly as
// DuckDB's replace() does, so the port and the warehouse agree on the misses
// as well as the hits.
const USPS = [
  ['northwest', 'nw'], ['northeast', 'ne'],
  ['southwest', 'sw'], ['southeast', 'se'],
  ['street', 'st'], ['avenue', 'ave'], ['boulevard', 'blvd'],
  ['road', 'rd'], ['drive', 'dr'], ['lane', 'ln'],
  ['parkway', 'pkwy'], ['highway', 'hwy'], ['suite', 'ste'],
];

function normalizeCompanyName(value){
  let text = rx(String(value ?? '').toLowerCase(), '[^a-z0-9 ]', ' ');
  text = rx(text, ' +', ' ').trim();
  text = rx(text, '^the ', '');
  text = rx(text, NAME_SUFFIXES, '');
  text = rx(text, NAME_SUFFIXES, '');
  return rx(text, ' +', ' ').trim();
}

function normalizeAddress(value){
  let text = rx(String(value ?? '').toLowerCase(), '[^a-z0-9 ]', ' ');
  text = ' ' + rx(text, ' +', ' ') + ' ';
  for (const [long, short] of USPS) text = text.split(` ${long} `).join(` ${short} `);
  return rx(text, ' +', ' ').trim();
}

const digitsOnly = value => rx(String(value ?? ''), '[^0-9]', '') || null;

function urlDomain(value){
  let text = String(value ?? '').trim().toLowerCase();
  text = rx(text, '^https?://', '');
  text = rx(text, '^www[.]', '');
  text = rx(text, '[/?#].*$', '');
  return text || null;
}

const streetNumber = addressNorm => (addressNorm.match(/^[0-9]+/) || [''])[0] || null;

/* ---------- jaro_winkler_similarity ---------- */

function jaro(left, right){
  // DuckDB answers 0 for an empty side, including two empty sides.
  if (!left.length || !right.length) return 0;
  if (left === right) return 1;
  const window = Math.max(0, Math.floor(Math.max(left.length, right.length) / 2) - 1);
  const leftHit = new Array(left.length).fill(false);
  const rightHit = new Array(right.length).fill(false);
  let matches = 0;
  for (let i = 0; i < left.length; i++) {
    const from = Math.max(0, i - window);
    const to = Math.min(i + window + 1, right.length);
    for (let j = from; j < to; j++) {
      if (rightHit[j] || left[i] !== right[j]) continue;
      leftHit[i] = true; rightHit[j] = true; matches++;
      break;
    }
  }
  if (!matches) return 0;
  let outOfOrder = 0;
  for (let i = 0, k = 0; i < left.length; i++) {
    if (!leftHit[i]) continue;
    while (!rightHit[k]) k++;
    if (left[i] !== right[k]) outOfOrder++;
    k++;
  }
  // DuckDB halves the out-of-order count in integer arithmetic, so an odd
  // count rounds down. Using 1.5 here is the textbook formula and the wrong
  // answer: it costs 0.056 on 'po box 725489' against '5200 buffington rd'.
  const transpositions = Math.floor(outOfOrder / 2);
  return (matches / left.length + matches / right.length
    + (matches - transpositions) / matches) / 3;
}

// DuckDB's scaling: 0.1 per shared prefix character, at most 4 characters, and
// only on a pair that already scores above 0.7. Without that gate '1030 delta
// blvd' against '1 coca cola plaza nw' collects a bonus for the shared '1' and
// the port reads 0.049 higher than the warehouse.
function jaroWinkler(left, right){
  const score = jaro(left, right);
  if (score <= 0.7) return score;
  const limit = Math.min(4, left.length, right.length);
  let prefix = 0;
  while (prefix < limit && left[prefix] === right[prefix]) prefix++;
  return score + prefix * 0.1 * (1 - score);
}

/* ---------- the stage models ---------- */

// seeds/company_name_aliases.csv, read at runtime rather than baked in.
let ALIASES = new Map();
function setAliases(csvText){
  const map = new Map();
  const lines = String(csvText || '').trim().split('\n').slice(1);
  for (const line of lines) {
    const [alias, canonical] = line.split(',').map(cell => (cell || '').trim());
    if (!alias || !canonical) continue;
    map.set(normalizeCompanyName(alias), normalizeCompanyName(canonical));
  }
  ALIASES = map;
}
const aliasCount = () => ALIASES.size;

// One record through stg_company / stg_purchased_company. Both stage models
// build the same match keys, which is the whole point of the macro file.
function matchKeys(record){
  const nameNorm = normalizeCompanyName(record.name);
  const addressNorm = normalizeAddress(record.address);
  const digits = digitsOnly(record.phone);
  return {
    name_norm: nameNorm,
    name_match: ALIASES.get(nameNorm) || nameNorm,
    address_norm: addressNorm,
    street_num: streetNumber(addressNorm),
    city_norm: (String(record.city ?? '').trim().toLowerCase()) || null,
    state_norm: (String(record.state ?? '').trim().toUpperCase()) || null,
    zip5: digitsOnly(record.zip) ? digitsOnly(record.zip).slice(0, 5) : null,
    phone10: digits ? digits.slice(-10) : null,
    web_domain: urlDomain(record.website),
  };
}

/* ---------- trn_scored_pairs.sql ---------- */

const BLOCK_KEYS = [
  {label: 'zip5', keys: ['zip5']},
  {label: 'city_norm + state_norm', keys: ['city_norm', 'state_norm']},
  {label: 'phone10', keys: ['phone10']},
  {label: 'web_domain', keys: ['web_domain']},
];

// SQL equality: a null never joins.
const same = (a, b) => a != null && b != null && a === b;

function score(a, b){
  const blocked = BLOCK_KEYS.filter(k => k.keys.every(key => same(a[key], b[key])));
  const zip_match = same(a.zip5, b.zip5);
  const city_match = same(a.city_norm, b.city_norm) && same(a.state_norm, b.state_norm);
  const street_match = same(a.street_num, b.street_num);
  const phone_match = same(a.phone10, b.phone10);
  const domain_match = same(a.web_domain, b.web_domain);
  const name_sim = jaroWinkler(a.name_match, b.name_match);
  const addr_sim = jaroWinkler(a.address_norm, b.address_norm);
  let match_class = null;
  if (name_sim >= 0.85 && (zip_match || city_match) && street_match && addr_sim >= 0.70) {
    match_class = 'duplicate';
  } else if ((phone_match || domain_match) && name_sim >= 0.80 && street_match) {
    match_class = 'duplicate';
  }
  return {name_sim, addr_sim, zip_match, city_match, street_match, phone_match,
          domain_match, hard_key_match: phone_match || domain_match,
          match_class, blocked: blocked.map(k => k.label),
          is_candidate: blocked.length > 0};
}

/* ---------- trn_pair_band.sql ---------- */

// cutoffs: the rows of seeds/match_band.csv, as published in bands.json.
function band(scored, cutoffs){
  const row = name => (cutoffs || []).find(c => c.band === name) || {};
  const weakAddress = row('review_weak_address');
  const hardKeyOnly = row('review_hard_key_only');
  const weakName = row('review_weak_name');
  const n = Number(scored.name_sim), a = Number(scored.addr_sim);
  if (scored.match_class === 'duplicate') {
    return {pair_band: 'auto_duplicate', band_reason: 'the rules already agree'};
  }
  if (n >= Number(weakAddress.name_sim_min) && a >= Number(weakAddress.addr_sim_min)) {
    return {pair_band: 'review', band_reason: 'review_weak_address'};
  }
  if (scored.hard_key_match && n >= Number(hardKeyOnly.name_sim_min)) {
    return {pair_band: 'review', band_reason: 'review_hard_key_only'};
  }
  if (n >= Number(weakName.name_sim_min) && n < Number(weakName.name_sim_max)
      && a >= Number(weakName.addr_sim_min)) {
    return {pair_band: 'review', band_reason: 'review_weak_name'};
  }
  return {pair_band: 'auto_new', band_reason: 'nothing close enough'};
}

// Everything the widget needs about one pair, in one call.
function evaluate(recordA, recordB, cutoffs){
  const a = matchKeys(recordA), b = matchKeys(recordB);
  const scored = score(a, b);
  const banded = scored.is_candidate
    ? band(scored, cutoffs)
    : {pair_band: 'not_a_candidate', band_reason: 'no blocking key agrees'};
  return {a, b, ...scored, ...banded};
}

// The line the pipeline would write about this pair.
function sentence(result){
  if (!result.is_candidate) {
    return 'not a candidate: no blocking key agrees, so the pair is never scored';
  }
  return `${result.pair_band}: name ${result.name_sim.toFixed(2)}, `
    + `address ${result.addr_sim.toFixed(2)} · ${result.band_reason.replace(/_/g, ' ')}`;
}

/* ---------- the prompt ---------- */

// The template comes from docs/data/tiebreak.json, which scripts/scenario.py
// reads out of scripts/tiebreak.py. One template, three callers: the CI run,
// the owner's dispatch, and the model in the visitor's browser.
const dash = value => (String(value ?? '').trim() || '—');

function buildPrompt(template, recordA, recordB){
  const fields = {
    a_name: recordA.name, a_address: recordA.address, a_city: recordA.city,
    a_state: recordA.state, a_zip: recordA.zip, a_phone: recordA.phone,
    a_domain: urlDomain(recordA.website),
    b_name: recordB.name, b_address: recordB.address, b_city: recordB.city,
    b_state: recordB.state, b_zip: recordB.zip, b_phone: recordB.phone,
    b_domain: urlDomain(recordB.website),
  };
  return Object.entries(fields).reduce(
    (text, [key, value]) => text.split(`{${key}}`).join(dash(value)), template);
}

// The same strictness as parse() in scripts/tiebreak.py: an object, a verdict
// we recognise, a confidence we can use. Anything else is not an answer.
const VERDICTS = ['duplicate', 'new', 'needs_human'];
function parseVerdict(raw){
  let answer;
  try { answer = JSON.parse(raw); } catch (err) { return null; }
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return null;
  if (!VERDICTS.includes(answer.verdict)) return null;
  const confidence = Number(answer.confidence);
  if (!Number.isFinite(confidence)) return null;
  const reason = String(answer.reason ?? '').trim().replace(/\n/g, ' ');
  return {verdict: answer.verdict,
          confidence: Math.round(Math.min(1, Math.max(0, confidence)) * 100) / 100,
          reason: reason.slice(0, 240) || 'no reason given'};
}

root.TRYIT = {normalizeCompanyName, normalizeAddress, digitsOnly, urlDomain,
              streetNumber, jaro, jaroWinkler, setAliases, aliasCount, matchKeys,
              score, band, evaluate, sentence, buildPrompt, parseVerdict,
              BLOCK_KEYS, VERDICTS};

})(typeof window === 'undefined' ? globalThis : window);
