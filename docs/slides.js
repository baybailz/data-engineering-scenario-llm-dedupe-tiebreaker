/* Slides for this scenario. Each slide: {id, kicker, render(), after?}.
   S exposes the shell helpers, the live data (S.D) and the config (S.CFG).

   Three payloads are written by scripts/scenario.py through the extra() hook
   rather than by the shell, so the deck fetches them itself:
     bands.json      every candidate pair as a point, plus the cutoff seed
     tiebreak.json   the prompt template and one worked example
     scorecard.json  the model against golden/review_pairs.json */
'use strict';
const m = t => `<span class="mono">${t}</span>`;

/* Classes this deck needs that the generic shell does not ship. Kept here so
   docs/index.html stays the shell for every scenario in the series. */
document.head.insertAdjacentHTML('beforeend', `<style>
  .b-hold{color:var(--warn);background:var(--warn-soft);border-color:var(--warn-line)}
  .b-llm{color:var(--accent);background:var(--accent-soft);border-color:var(--accent)}
  .b-human{color:var(--accent-deep);background:var(--accent-soft);border-color:var(--border2)}
  .kpirow{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:12px;
    padding:18px 20px;border-bottom:1px solid var(--border)}
  .kpi{background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:12px 14px}
  .kpiv{font-size:26px;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
  .kpil{font-size:12px;color:var(--ink2);margin-top:2px}
  .kpis{font-size:11.5px;color:var(--ink3);margin-top:3px}
  .bandwrap{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
  .bandwrap svg{width:100%;height:auto;display:block}
  .bandpt{stroke-width:1}
  .bandax{stroke:var(--border2);stroke-width:1}
  .bandcut{stroke:var(--accent);stroke-width:1.4;stroke-dasharray:5 4;opacity:.75}
  .bandlbl{fill:var(--ink3);font-size:11px;font-family:'JetBrains Mono',monospace}
  .pairgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
  .reccard{background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:14px 16px}
  .reccard h4{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--ink3);margin:0 0 8px}
  .reccard dl{display:grid;grid-template-columns:76px 1fr;gap:4px 10px;margin:0;font-size:13.5px}
  .reccard dt{color:var(--ink3);font-size:12px;font-family:'JetBrains Mono',monospace}
  .reccard dd{margin:0;color:var(--ink)}
  .bullets{display:grid;gap:8px;margin:16px 0 0;padding:0;list-style:none}
  .bullets li{font-size:14px;color:var(--ink2)}
  .bullets b{color:var(--ink)}
  .trygrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(262px,1fr));gap:14px;padding:16px 20px}
  .tryform{display:grid;gap:6px}
  .tryform label{display:grid;grid-template-columns:74px 1fr;align-items:center;gap:10px}
  .tryform label span{font-size:11.5px;color:var(--ink3);font-family:'JetBrains Mono',monospace}
  .tryform input{width:100%;font:inherit;font-size:13px;padding:5px 8px;border-radius:8px;
    border:1px solid var(--border);background:var(--surface);color:var(--ink)}
  .tryform input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
  .trypick{font:inherit;font-size:12.5px;padding:5px 8px;border-radius:8px;
    border:1px solid var(--border);background:var(--surface);color:var(--ink2)}
  .trykeys{display:grid;grid-template-columns:132px minmax(0,1fr) minmax(0,1fr) 20px;
    gap:3px 14px;align-items:center;padding:14px 20px;border-top:1px solid var(--border)}
  .trykeys .kh{font-size:10.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--ink3)}
  .trykeys .kk,.trykeys .kv{font-family:'JetBrains Mono',monospace;font-size:12.5px;overflow-wrap:anywhere}
  .trykeys .kk{color:var(--ink3)}
  .trykeys .kv{color:var(--ink)}
  .trykeys .keq{color:var(--good);text-align:center}
  .tryrow{display:flex;flex-wrap:wrap;gap:10px 22px;align-items:center;
    padding:13px 20px;border-top:1px solid var(--border)}
  .tryrow .lbl{font-size:11.5px;color:var(--ink3);font-family:'JetBrains Mono',monospace}
  .sig{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:2px 9px;
    font-family:'JetBrains Mono',monospace;border:1px solid var(--border);border-radius:999px;
    color:var(--ink3);background:var(--surface2)}
  .sig.on{color:var(--good);background:var(--good-soft);border-color:var(--good-line)}
  .trysay{padding:12px 20px;border-top:1px solid var(--border);color:var(--ink2);
    font-family:'JetBrains Mono',monospace;font-size:12.5px;overflow-wrap:anywhere}
  .vcard{margin:14px 20px 4px;padding:14px 16px;border:1px solid var(--border);
    border-radius:12px;background:var(--surface2)}
  .vhead{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
  .vreason{margin-top:9px;font-size:13.5px;color:var(--ink)}
  .vmeta{margin-top:7px;font-size:11px;color:var(--ink3);font-family:'JetBrains Mono',monospace}
  .tryrow .hint,.vcard .lbl{color:var(--ink3);font-size:12px}
  .tryrow .spacer{flex:1}
</style>`);

let BANDS = null, TB = null, SC = null, EX = null, PUBLISHED = null;
const grab = (name, set) => fetch(`data/${name}?t=${Date.now()}`, {cache: 'no-store'})
  .then(r => r.ok ? r.json() : null).then(d => {set(d); S.render();}).catch(() => {});
/* Re-fetched after every run: panels.js calls this from afterRun, since the
   shell only knows how to reload the files it wrote itself. */
window.reloadScenarioData = () => {
  grab('bands.json', d => BANDS = d);
  grab('tiebreak.json', d => TB = d);
  grab('scorecard.json', d => SC = d);
  grab('try_examples.json', d => {EX = d; useExamples();});
  grab('try_verdict.json', d => PUBLISHED = d);
};
window.reloadScenarioData();

const notYet = what => `<p class="lead">${what} is not published yet. It lands with the
  next pipeline run.</p>`;

/* ---- the banding picture ---- */
const BAND_FILL = {auto_duplicate: 'var(--dup)', auto_new: 'var(--ink3)', review: 'var(--warn)'};
function bandScatter(){
  const pairs = BANDS.pairs || [];
  const W = 1040, H = 268, L = 54, R = 40, T = 14, B = 36;
  const x = v => L + (v - 0.3) / 0.72 * (W - L - R);
  const y = v => H - B - v * (H - T - B);
  const cut = (BANDS.cutoffs || []).find(c => c.band === 'review_weak_address') || {};
  const nameCut = Number(cut.name_sim_min || 0.8), addrCut = Number(cut.addr_sim_min || 0.55);
  const dots = pairs.map(p => `<circle class="bandpt" cx="${x(Math.max(0.3, p.x)).toFixed(1)}"
    cy="${y(p.y).toFixed(1)}" r="${p.band === 'review' ? 5.5 : 4}"
    fill="${BAND_FILL[p.band]}" fill-opacity="${p.band === 'review' ? 0.95 : 0.42}"
    stroke="${p.band === 'review' ? 'var(--warn)' : 'none'}"><title>${S.esc(p.name)} vs ${S.esc(p.matched)} · ${p.band}</title></circle>`).join('');
  const ticks = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0].map(v =>
    `<text class="bandlbl" x="${x(v)}" y="${H - B + 18}" text-anchor="middle">${v.toFixed(1)}</text>`).join('')
    + [0, 0.25, 0.5, 0.75, 1].map(v =>
      `<text class="bandlbl" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(2)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="name similarity against address similarity, coloured by band">
    <line class="bandax" x1="${L}" y1="${T}" x2="${L}" y2="${H - B}"/>
    <line class="bandax" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>
    <line class="bandcut" x1="${x(nameCut)}" y1="${T}" x2="${x(nameCut)}" y2="${H - B}"/>
    <line class="bandcut" x1="${L}" y1="${y(addrCut)}" x2="${W - R}" y2="${y(addrCut)}"/>
    <text class="bandlbl" x="${x(nameCut) + 6}" y="${T + 12}">name_sim_min ${nameCut}</text>
    <text class="bandlbl" x="${L + 8}" y="${y(addrCut) - 6}">addr_sim_min ${addrCut}</text>
    ${ticks}${dots}
    <text class="bandlbl" x="${(W + L) / 2}" y="${H - 4}" text-anchor="middle">name similarity</text>
  </svg>`;
}

/* ---- "try two records": the matcher in the browser ---- */
/* docs/tryit.js is the port of macros/normalize.sql, trn_scored_pairs.sql and
   trn_pair_band.sql. It is a separate file so it can be run outside a browser
   and diffed against DuckDB; the shell only loads slides.js and panels.js, so
   this pulls it in the same way the payloads above are pulled. */
(function loadRules(){
  const tag = document.createElement('script');
  tag.src = 'tryit.js';
  tag.onload = () => {useExamples(); S.render();};
  document.head.appendChild(tag);
})();

const WEBLLM_CDN = 'https://esm.run/@mlc-ai/web-llm@0.2.84';
const WEBLLM_MODEL = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';
const WEBLLM_SIZE = '~280 MB';
const BLANK = {name: '', address: '', city: '', state: '', zip: '', phone: '', website: ''};
const TRY_FIELDS = [['name', 'company'], ['address', 'address'], ['city', 'city'],
                    ['state', 'state'], ['zip', 'zip'], ['phone', 'phone'],
                    ['website', 'website']];
const BAND_BADGE = {auto_duplicate: 'b-dup', auto_new: 'b-new', review: 'b-hold',
                    not_a_candidate: 'b-crm'};
let TRY = {a: {...BLANK}, b: {...BLANK}, pick: '', verdict: null, status: '',
           busy: false, engine: null};

/* The aliases the stage models join on, shipped with the examples so the
   browser normalises names the same way the warehouse does. */
function useExamples(){
  if (!window.TRYIT || !EX) return;
  TRYIT.setAliases(EX.aliases || '');
  const first = (EX.pairs || [])[0];
  if (first && !TRY.pick) {TRY.a = clean(first.a); TRY.b = clean(first.b); TRY.pick = first.pair_key;}
}
const clean = rec => Object.fromEntries(TRY_FIELDS.map(([f]) => [f, rec[f] ?? '']));
const cutoffs = () => BANDS?.cutoffs || EX?.cutoffs || [];

const tryForm = (side, title) => `<div class="reccard"><h4>${title}</h4>
  <div class="tryform">${TRY_FIELDS.map(([field, label]) => `<label><span>${label}</span>
    <input class="tryin" data-side="${side}" data-field="${field}" spellcheck="false"
      value="${S.esc(TRY[side][field] ?? '')}"></label>`).join('')}</div></div>`;

function tryPicker(){
  const groups = ['review', 'auto_duplicate', 'auto_new'];
  const options = groups.map(group => {
    const items = (EX.pairs || []).filter(p => p.band === group);
    return items.length ? `<optgroup label="${group}">${items.map(p =>
      `<option value="${S.esc(p.pair_key)}"${p.pair_key === TRY.pick ? ' selected' : ''}
        >${S.esc(p.label)}</option>`).join('')}</optgroup>` : '';
  }).join('');
  return `<select class="trypick" id="tryPick" aria-label="swap in an example pair">
    <option value="">swap in an example…</option>${options}</select>`;
}

/* The match keys, side by side, as the stage models would write them. */
function keyRows(result){
  const rows = [['name_match', 'name_match'], ['address_norm', 'address_norm'],
                ['street_num', 'street_num'], ['zip5', 'zip5'],
                ['city_norm', 'city_norm'], ['phone10', 'phone10'],
                ['web_domain', 'web_domain']];
  const show = v => v == null || v === '' ? '∅' : S.esc(v);
  return `<div class="trykeys"><div class="kh">match key</div><div class="kh">A</div>
    <div class="kh">B</div><div class="kh"></div>
    ${rows.map(([label, key]) => {
      const left = result.a[key], right = result.b[key];
      const agree = left != null && left !== '' && left === right;
      return `<div class="kk">${label}</div><div class="kv">${show(left)}</div>
        <div class="kv">${show(right)}</div><div class="keq">${agree ? '=' : ''}</div>`;
    }).join('')}</div>`;
}

const sig = (label, on) => `<span class="sig${on ? ' on' : ''}">${label}</span>`;

function tryOutHtml(){
  const result = TRYIT.evaluate(TRY.a, TRY.b, cutoffs());
  const band = result.pair_band;
  return keyRows(result)
    + `<div class="tryrow"><span class="lbl">name_sim</span>${S.meter(result.name_sim)}
        <span class="lbl">addr_sim</span>${S.meter(result.addr_sim)}
        <span class="spacer"></span>${S.badge(band, BAND_BADGE[band] || 'b-crm')}</div>
       <div class="tryrow">
        ${sig('blocking key', result.is_candidate)}${sig('zip5', result.zip_match)}
        ${sig('city + state', result.city_match)}${sig('street number', result.street_match)}
        ${sig('phone', result.phone_match)}${sig('domain', result.domain_match)}
        ${sig('rules say duplicate', result.match_class === 'duplicate')}</div>
       <div class="trysay">${S.esc(TRYIT.sentence(result))}</div>`;
}

/* The ask, and who does the asking. Only the review band is ever asked: that
   is the whole rule, and it holds here as well as on the runner. */
function tryAskHtml(){
  const result = TRYIT.evaluate(TRY.a, TRY.b, cutoffs());
  if (result.pair_band !== 'review') {
    return `<div class="tryrow"><span class="hint">The model is never asked${result.is_candidate
      ? `: the rules settle this pair · <span class="mono">${S.esc(result.band_reason)}</span>`
      : ': the pair is never a candidate, so it is never scored'}.</span></div>`;
  }
  const answer = TRY.verdict || publishedVerdict();
  const busy = TRY.busy;
  const ci = S.token()
    ? `<button class="btn btn-primary" data-try-ci ${busy ? 'disabled' : ''}>Ask the model on CI
        <span class="arr">→</span></button>`
    : '';
  return `<div class="tryrow">${ci}
      <button class="btn btn-ghost" data-try-browser ${busy ? 'disabled' : ''}>Run a small model in your
        browser (${WEBLLM_SIZE})</button>
      <span class="hint">${S.token()
        ? `CI runs ${S.esc(TB?.model || 'qwen2.5:3b')} on the runner and commits the answer.`
        : 'Nothing downloads until you press it.'}</span></div>
    ${TRY.status ? `<div class="trysay">${S.esc(TRY.status)}</div>` : ''}
    ${answer ? verdictCard(answer) : ''}`;
}

/* The last pair the pipeline was asked about from this widget. If it is the
   pair on screen, the answer is already published and there is nothing to ask. */
const sameRecord = (left, right) => !!left && !!right
  && TRY_FIELDS.every(([field]) => (left[field] ?? '') === (right[field] ?? ''));
function publishedVerdict(){
  if (!PUBLISHED) return null;
  if (!sameRecord(PUBLISHED.record_a, TRY.a) || !sameRecord(PUBLISHED.record_b, TRY.b)) return null;
  return {...PUBLISHED, source: `${PUBLISHED.model} on the CI runner`};
}

const VB = {duplicate: 'b-dup', new: 'b-new', needs_human: 'b-hold'};
function verdictCard(v){
  return `<div class="vcard"><div class="vhead">
      ${S.badge(v.verdict, VB[v.verdict] || 'b-crm')}${S.meter(v.confidence)}
      <span class="spacer"></span><span class="lbl">${S.esc(v.source)}</span></div>
    <div class="vreason">${S.esc(v.reason)}</div>
    <div class="vmeta">${S.esc(v.model)} · ${S.esc(v.latency_ms)} ms · prompt
      ${S.esc(v.prompt_version || '—')}${v.at ? ` · ${S.esc(v.at)}` : ''}</div></div>`;
}

function tryWidget(){
  if (!window.TRYIT || !EX) {
    return `<div class="card"><div class="empty">The matcher is still loading.</div></div>`;
  }
  return `<div class="card" id="tryWidget">
    <div class="cardhead"><h2>Two records</h2>
      <span class="hint">normalised, scored and banded in this page · cutoffs from
        <span class="mono">seeds/match_band.csv</span> · ${TRYIT.aliasCount()} aliases</span>
      <span class="spacer"></span>${tryPicker()}</div>
    <div class="trygrid">${tryForm('a', 'Record A')}${tryForm('b', 'Record B')}</div>
    <div id="tryOut">${tryOutHtml()}</div>
    <div id="tryAsk">${tryAskHtml()}</div>
    <div class="loadbar"><span class="hint"><span class="mono">docs/tryit.js</span> is a port of
      <span class="mono">macros/normalize.sql</span>, <span class="mono">trn_scored_pairs.sql</span>
      and <span class="mono">trn_pair_band.sql</span>. It agrees with DuckDB to the last decimal on
      every pair the pipeline has scored.</span></div>
  </div>`;
}

/* Repaint the answer without touching the inputs, so typing keeps its caret. */
function paintTry(){
  const out = document.getElementById('tryOut'), ask = document.getElementById('tryAsk');
  if (!out || !ask || !window.TRYIT) return;
  out.innerHTML = tryOutHtml();
  ask.innerHTML = tryAskHtml();
}
const setStatus = text => {TRY.status = text; paintTry();};

document.addEventListener('input', event => {
  const input = event.target.closest('.tryin');
  if (!input) return;
  TRY[input.dataset.side][input.dataset.field] = input.value;
  TRY.verdict = null; TRY.status = '';
  if (TRY.busy) return;  // a run in flight is about the records it was given
  paintTry();
});
document.addEventListener('change', event => {
  if (!event.target.closest('#tryPick')) return;
  const pair = (EX?.pairs || []).find(p => p.pair_key === event.target.value);
  if (!pair) return;
  TRY = {...TRY, a: clean(pair.a), b: clean(pair.b), pick: pair.pair_key,
         verdict: null, status: ''};
  S.render();
});
document.addEventListener('click', event => {
  if (event.target.closest('[data-try-ci]')) askOnCI();
  else if (event.target.closest('[data-try-browser]')) askInBrowser();
});

/* Path 1: the owner dispatches the real workflow. Same script, same model, one
   pair. The run writes docs/data/try_verdict.json and nothing else. */
async function askOnCI(){
  if (S.running || TRY.busy) return;
  TRY.busy = true;
  setStatus('Dispatching tiebreak_pair…');
  try {
    await S.runPipeline('tiebreak_pair', {record_a: JSON.stringify(TRY.a),
                                          record_b: JSON.stringify(TRY.b)});
    const published = await fetchVerdict();
    if (!published) throw new Error('the run finished but published no verdict');
    TRY.verdict = {...published, source: `${published.model} on the CI runner`};
    TRY.busy = false; setStatus('');
  } catch (err) {
    TRY.busy = false; setStatus(`Could not get an answer from CI: ${err.message}.`);
  }
}

async function fetchVerdict(){
  const name = 'try_verdict.json';
  if (S.token()) {
    const response = await fetch(
      `https://api.github.com/repos/${S.CFG.repo}/contents/docs/data/${name}?ref=main`,
      {headers: {Accept: 'application/vnd.github.raw+json',
                 Authorization: `Bearer ${S.token()}`}}).catch(() => null);
    if (response?.ok) return response.json();
  }
  const response = await fetch(`data/${name}?t=${Date.now()}`, {cache: 'no-store'})
    .catch(() => null);
  return response?.ok ? response.json() : null;
}

/* Path 2: no token, no runner. A 0.5B model in the visitor's own browser, on
   the same prompt and through the same parser. It is a smaller model than the
   pipeline's and the card says so. */
async function askInBrowser(){
  if (TRY.busy) return;
  if (!navigator.gpu) {
    setStatus('This browser has no WebGPU, so the model cannot run here. '
      + 'The dim_llm_verdict tab has every verdict the pipeline has already given.');
    return;
  }
  if (!TB?.template) {setStatus('The prompt has not been published yet.'); return;}
  TRY.busy = true;
  try {
    setStatus(`Loading ${WEBLLM_MODEL}…`);
    const webllm = await import(WEBLLM_CDN);
    if (!TRY.engine) {
      TRY.engine = await webllm.CreateMLCEngine(WEBLLM_MODEL, {
        initProgressCallback: report => setStatus(report.text || 'Loading…'),
      });
    }
    setStatus('Asking…');
    const prompt = TRYIT.buildPrompt(TB.template, TRY.a, TRY.b);
    const started = performance.now();
    let answer = null;
    for (let attempt = 0; attempt < 2 && !answer; attempt++) {
      const reply = await TRY.engine.chat.completions.create({
        messages: [{role: 'user', content: prompt}],
        temperature: 0, max_tokens: 160, response_format: {type: 'json_object'},
      });
      answer = TRYIT.parseVerdict(reply.choices?.[0]?.message?.content ?? '');
    }
    // The same shrug the pipeline records when the answer is unusable twice.
    answer = answer || {verdict: 'needs_human', confidence: 0,
                        reason: 'the model did not return a usable verdict twice running'};
    TRY.verdict = {...answer, model: WEBLLM_MODEL,
                   prompt_version: TB.version, latency_ms: Math.round(performance.now() - started),
                   source: `Qwen2.5-0.5B in your browser (the CI pipeline uses ${TB.model || 'qwen2.5:3b'})`};
    TRY.busy = false; setStatus('');
  } catch (err) {
    // WebGPU failures come back as a paragraph. One line is the whole message.
    const first = String(err?.message || err).split('. ')[0];
    TRY.busy = false; setStatus(`Could not run the model here: ${first.slice(0, 140)}.`);
  }
}

window.SLIDES = [
  {id:'title', kicker:'BI · ETL SCENARIO', render(){
    return `<div class="titleslide">
      <div class="kicker">Scenario walkthrough</div>
      <h2>Rules decide the clear cases.<br>A small model breaks the ties.</h2>
      <div class="stackchips">
        <span class="schip hot">python</span><span class="schip hot">dbt</span>
        <span class="schip">duckdb</span><span class="schip">github actions</span>
        <span class="schip">ollama · qwen2.5:3b</span>
      </div>
      <div class="whw"><span class="whw-k">What</span><span>The company matcher is sure about most pairs. On a few it should not be: a PO box versus a street, a second trading name, the same brand two miles away.</span><span class="whw-k">How</span><span>Rules decide the clear cases. Only the murky pairs go to a small language model, which answers duplicate, new, or ask a human, with a reason. Every answer is stored and scored against known truth.</span><span class="whw-k">Why</span><span>It shows where a language model belongs in a data pipeline: as a tiebreaker with an audit trail, not as the decider. And it runs free.</span></div>
      <div class="byline">${S.esc(S.CFG.author)}</div>
    </div>`;}},

  {id:'assumptions', kicker:'ASSUMPTIONS & STRATEGY', render(){
    return `<h2>Assumptions &amp; strategy</h2>
      <div class="ptsec">What I assumed</div>
      <ul class="pointlist">
        <li><span class="pt">1</span><span><b>Rules first.</b> The matcher keeps every pair it can
          decide; the model is offered only the band the scores cannot settle.</span></li>
        <li><span class="pt">2</span><span><b>The model never overrides a rule.</b> Pairs in
          ${m('auto_duplicate')} and ${m('auto_new')} are never sent; a test fails the build if
          one is.</span></li>
        <li><span class="pt">3</span><span><b>needs_human is a valid answer.</b> A shrug parks the
          record in a queue: not imported, not thrown away.</span></li>
        <li><span class="pt">4</span><span><b>Every call is audited.</b> Verdict, confidence,
          reason, model, prompt version and latency land in ${m('dim_llm_verdict')}.</span></li>
        <li><span class="pt">5</span><span><b>The model runs free on the CI runner.</b> Ollama on
          ubuntu-latest, weights cached between runs, no key and no per-call cost.</span></li>
      </ul>
      <div class="ptsec">How I built it</div>
      <ul class="pointlist">
        <li><span class="pt">1</span><span><b>The band is data.</b> Cutoffs live in
          ${m('seeds/match_band.csv')}, so moving one is an edit a steward can make.</span></li>
        <li><span class="pt">2</span><span><b>Two dbt builds, one workflow.</b> Build the band,
          ask the model, build everything downstream on the answers.</span></li>
        <li><span class="pt">3</span><span><b>Answers are committed.</b> CI rebuilds from
          ${m('seeds/llm_verdict.csv')} and calls nothing, so a pull request is deterministic and
          free.</span></li>
        <li><span class="pt">4</span><span><b>Scored against a golden set.</b> Every review pair
          has a hand-written true label, so the claim is a number rather than a
          feeling.</span></li>
      </ul>`;}},

  {id:'arch', kicker:'THE ARCHITECTURE', render(){
    return `<h2>The architecture</h2>
      <p class="lead">One dispatch, five steps: Python lands the file, dbt builds the review
        band, ${m('tiebreak.py')} asks the local model about that band and writes the verdicts
        back as a seed, dbt builds everything downstream on them, and the results are committed
        as JSON. The second build exists because the first one tells us what to ask.</p>
      <div class="diagram" style="position:relative">
        ${S.isNarrow() ? S.archFlow() : S.svgArch()}
        ${S.isNarrow() ? '' : `<button class="zoombtn" id="archZoomBtn">${
          S.archZoom ? '&#8854; full picture' : '&#8853; zoom to pipeline'}</button>`}
      </div>`;}},

  {id:'lineage', kicker:'DBT LINEAGE', render(){
    return `<h2>dbt lineage</h2>
      <p class="lead">${m('trn_pair_band')} splits the pairs. ${m('llm_verdict')} is a seed
        because the answers come from outside dbt and have to be reproducible inside it.
        ${m('trn_pair_verdict')} is where the three deciders meet. Read from the dbt manifest
        after the last build, so the picture cannot drift from the project.</p>
      <div class="diagram" style="margin:34px 0 24px">${
        S.isNarrow() ? S.dagFlow() : S.svgDag()}</div>
      ${S.dagLegend()}`;}},

  {id:'code', kicker:'THE CODE', render(){
    const files = S.D.models?.files || [];
    if (!files.length) return `<h2>The code</h2>${notYet('The project source')}`;
    const lines = files.reduce((a, f) => a + f.sql.split('\n').length, 0);
    return `<h2>The code</h2>
      <p class="lead">${files.length} files, ~${Math.round(lines / 10) * 10} lines.
        Press ▶ on a model to see its rows from the last run.</p>
      ${S.ideHtml()}`;},
   after(){}},

  {id:'bands', kicker:'THE HARD PART · WHERE THE RULES STOP', render(){
    if (!BANDS) return `<h2>Where the rules stop</h2>${notYet('The band picture')}`;
    const counts = (BANDS.pairs || []).reduce((a, p) => (a[p.band] = (a[p.band] || 0) + 1, a), {});
    const review = (BANDS.pairs || []).filter(p => p.band === 'review')
      .sort((a, b) => a.reason.localeCompare(b.reason) || a.name.localeCompare(b.name));
    const rows = review.map(p => `<tr class="rowdup">
      <td><b>${S.esc(p.name)}</b></td>
      <td>${S.esc(p.matched)}</td>
      <td>${S.meter(p.x)}</td>
      <td>${S.meter(p.y)}</td>
      <td class="mono faded">${S.esc(p.reason)}</td></tr>`).join('');
    return `<h2>Where the rules stop</h2>
      <p class="lead">Every candidate pair, name similarity against address similarity.
        Grey is decided: ${counts.auto_duplicate || 0} duplicates, ${counts.auto_new || 0} clearly
        unrelated. Amber is the ${counts.review || 0} pairs the scores do not settle. The cutoffs
        are the dashed lines, and they are rows in ${m('seeds/match_band.csv')}, not
        constants in SQL.</p>
      <div class="bandwrap">${bandScatter()}</div>
      <div class="verdicts scrollbox" style="max-height:210px;margin-top:14px"><table>
        <thead><tr><th>Purchased record</th><th>Compared against</th><th>Name sim</th>
          <th>Addr sim</th><th>Band</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`;}},

  {id:'onepair', kicker:'THE HARD PART · ONE PAIR', render(){
    if (!TB?.example) return `<h2>One pair, one answer</h2>${notYet('The worked example')}`;
    const e = TB.example;
    const card = (title, name, address, extra) => `<div class="reccard"><h4>${title}</h4>
      <dl><dt>name</dt><dd><b>${S.esc(name)}</b></dd>
      <dt>address</dt><dd>${S.esc(address ?? '—')}</dd>${extra}</dl></div>`;
    const answer = JSON.stringify({verdict: e.verdict, confidence: e.confidence,
      reason: e.reason}, null, 2);
    return `<h2>One pair, one answer</h2>
      <p class="lead">${m(e.pair_key)} · name similarity ${Number(e.name_similarity).toFixed(2)},
        address similarity ${Number(e.address_similarity).toFixed(2)}. The rules will not call it:
        ${S.esc(e.band_reason.replace(/_/g, ' '))}. So it goes to the model.</p>
      <div class="pairgrid">
        ${card('Record A · purchased', e.company_name, e.address_1,
          `<dt>band</dt><dd class="mono">${S.esc(e.band_reason)}</dd>`)}
        ${card(`Record B · ${e.matched_side}`, e.matched_name, e.matched_address,
          `<dt>latency</dt><dd class="mono">${S.esc(e.latency_ms)} ms</dd>`)}
      </div>
      <div style="margin-top:16px">${S.codePanel(
        `${e.model} · format: json · temperature 0`, `prompt ${e.prompt_version}`,
        answer, 'sql', 0)}</div>
      <p class="lead" style="margin-top:14px">That answer is a row in ${m('dim_llm_verdict')}
        before it is a status anywhere. The reason ships with it, so every status traces back
        to the sentence that produced it.</p>`;}},

  {id:'prompt', kicker:'THE HARD PART · THE PROMPT', render(){
    if (!TB?.template) return `<h2>The prompt</h2>${notYet('The prompt')}`;
    return `<h2>The prompt</h2>
      <p class="lead">One prompt, one pair, no conversation. It is versioned by hash: change a
        word and every cached answer is re-asked on the next run.</p>
      ${S.codePanel('scripts/tiebreak.py · PROMPT_TEMPLATE',
        `version ${TB.version || '—'}`, TB.template, 'py', 320)}
      <ul class="bullets">
        <li><b>Structured output.</b> ${m('format: "json"')} plus a strict parser: an answer
          without a verdict we recognise gets one retry, then ${m('needs_human')}.</li>
        <li><b>Temperature 0, fixed seed.</b> The same pair asked twice gets the same sentence,
          so a verdict on the page is reproducible from the repository.</li>
        <li><b>Every verdict is stored with its reason.</b> Confidence, model tag, prompt version
          and latency go with it.</li>
      </ul>`;}},

  {id:'tryit', kicker:'THE HARD PART · TRY IT', render(){
    return `<h2>Try two records</h2>
      <p class="lead">The rules run here, in this page: the same normalisation, the same
        Jaro-Winkler, the same blocking keys, and the cutoffs read from
        ${m('seeds/match_band.csv')}. Type over a field and watch the band move. Only a pair
        that lands in ${m('review')} can be asked, and then either the pipeline answers it on
        the runner or a 0.5B model answers it in your browser.</p>
      ${tryWidget()}`;}},

  {id:'scorecard', kicker:'THE RESULT · THE SCORECARD', render(){
    if (!SC) return `<h2>The scorecard</h2>${notYet('The scorecard')}`;
    const num = v => v == null ? '—' : v.toFixed(2);
    const kpi = (v, l, s) => `<div class="kpi"><div class="kpiv">${v}</div>
      <div class="kpil">${l}</div><div class="kpis">${s}</div></div>`;
    const admitted = SC.counterfactual.records_admitted;
    return `<h2>The scorecard</h2>
      <p class="lead">${S.esc(SC.model || 'The model')} against
        ${m('golden/review_pairs.json')}, a hand-written true label for every review pair.
        Positive class is ${m('duplicate')}: the expensive mistake is letting one into master
        data.</p>
      <div class="kpirow" style="border:1px solid var(--border);border-radius:14px">
        ${kpi(num(SC.precision), 'precision', `${SC.false_positive} false positives`)}
        ${kpi(num(SC.recall), 'recall', `${SC.true_positive} of ${SC.true_positive + SC.false_negative} real duplicates`)}
        ${kpi(num(SC.f1), 'F1', `${SC.answered} of ${SC.review_pairs} pairs answered`)}
        ${kpi(`${Math.round((SC.needs_human_rate || 0) * 100)}%`, 'needs_human',
          `${SC.abstained} pairs sent to a person`)}
        ${kpi(`${SC.seconds_last_run ?? '—'} s`, 'last run',
          `${SC.asked_last_run ?? 0} calls at ${SC.tok_per_s ?? '—'} tok/s`)}
      </div>
      <p class="lead" style="margin-top:18px"><b>The counterfactual.</b> Rules alone import the
        whole review band as new. That admits <b>${admitted}</b> duplicate
        ${admitted === 1 ? 'company' : 'companies'} into master data${SC.counterfactual.companies.length
          ? `: ${S.esc(SC.counterfactual.companies.join(', '))}` : ''}. The model caught
        ${SC.true_positive} and got ${SC.false_positive + SC.false_negative} pairs wrong.</p>
      <p class="lead"><b>${SC.review_pairs} labelled pairs is a golden set, not a benchmark.</b>
        A perfect score means the band is narrow. The model abstains on
        ${Math.round((SC.needs_human_rate || 0) * 100)}% of it. Matching is still the
        rules' job.</p>`;}},
];
