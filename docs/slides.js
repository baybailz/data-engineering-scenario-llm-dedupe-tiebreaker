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
</style>`);

let BANDS = null, TB = null, SC = null;
const grab = (name, set) => fetch(`data/${name}?t=${Date.now()}`, {cache: 'no-store'})
  .then(r => r.ok ? r.json() : null).then(d => {set(d); S.render();}).catch(() => {});
/* Re-fetched after every run: panels.js calls this from afterRun, since the
   shell only knows how to reload the files it wrote itself. */
window.reloadScenarioData = () => {
  grab('bands.json', d => BANDS = d);
  grab('tiebreak.json', d => TB = d);
  grab('scorecard.json', d => SC = d);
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
      <p class="lead">A deterministic matcher already imports company lists without creating
        duplicates. It is confident about most pairs and wrong to be confident about the rest:
        a PO box instead of a street, the same door under a second trading name, the same brand
        two miles away. Those pairs go to a 3B model running free on the CI runner. Every verdict
        it gives is stored with its reason, and it never overrules a rule.</p>
      <div class="byline">${S.esc(S.CFG.author)}</div>
    </div>`;}},

  {id:'assumptions', kicker:'ASSUMPTIONS & STRATEGY', render(){
    return `<h2>Assumptions &amp; strategy</h2>
      <div class="ptsec">What I assumed</div>
      <ul class="pointlist">
        <li><span class="pt">1</span><span><b>Rules first.</b> The deterministic matcher keeps
          every pair it can decide. The model is only offered the band the scores cannot
          settle.</span></li>
        <li><span class="pt">2</span><span><b>The model never overrides a rule.</b> A pair in
          ${m('auto_duplicate')} or ${m('auto_new')} is never sent, and a singular test fails the
          build if one is.</span></li>
        <li><span class="pt">3</span><span><b>needs_human is a valid answer.</b> A shrug parks the
          record in a queue. It is not imported and it is not thrown away.</span></li>
        <li><span class="pt">4</span><span><b>Every call is audited.</b> Verdict, confidence,
          reason, model, prompt version and latency land in ${m('dim_llm_verdict')}.</span></li>
        <li><span class="pt">5</span><span><b>The model runs free on the CI runner.</b> Ollama on
          ubuntu-latest, weights cached between runs. No key, no vendor, no per-call
          cost.</span></li>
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
        as JSON. The second build exists because the first one is what tells us what to ask.</p>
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
        unrelated. Amber is the ${counts.review || 0} pairs the scores do not settle — the cutoffs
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
        before it is a status anywhere. The reason ships with it, so the verdict on the
        dimension is traceable to the sentence that produced it.</p>`;}},

  {id:'prompt', kicker:'THE HARD PART · THE PROMPT', render(){
    if (!TB?.template) return `<h2>The prompt</h2>${notYet('The prompt')}`;
    return `<h2>The prompt</h2>
      <p class="lead">One prompt, one pair, no conversation. It is versioned by hash: change a
        word and every cached answer is re-asked on the next run.</p>
      ${S.codePanel('scripts/tiebreak.py · PROMPT_TEMPLATE',
        `version ${TB.version || '—'}`, TB.template, 'py', 320)}
      <ul class="bullets">
        <li><b>Structured output.</b> ${m('format: "json"')} plus a strict parser. An answer that
          is not an object with a verdict we recognise is not an answer: one retry, then
          ${m('needs_human')}.</li>
        <li><b>Temperature 0, fixed seed.</b> The same pair asked twice gets the same sentence,
          so a verdict on the page is reproducible from the repository.</li>
        <li><b>Every verdict is stored with its reason.</b> Confidence, model tag, prompt version
          and latency go with it. A verdict nobody can explain is not shippable.</li>
      </ul>`;}},

  {id:'scorecard', kicker:'THE RESULT · THE SCORECARD', render(){
    if (!SC) return `<h2>The scorecard</h2>${notYet('The scorecard')}`;
    const num = v => v == null ? '—' : v.toFixed(2);
    const kpi = (v, l, s) => `<div class="kpi"><div class="kpiv">${v}</div>
      <div class="kpil">${l}</div><div class="kpis">${s}</div></div>`;
    const admitted = SC.counterfactual.records_admitted;
    return `<h2>The scorecard</h2>
      <p class="lead">${S.esc(SC.model || 'The model')} against
        ${m('golden/review_pairs.json')}, a true label written by hand for every pair in the
        review band. Positive class is ${m('duplicate')}: the expensive mistake is letting one
        into master data.</p>
      <div class="kpirow" style="border:1px solid var(--border);border-radius:14px">
        ${kpi(num(SC.precision), 'precision', `${SC.false_positive} false positives`)}
        ${kpi(num(SC.recall), 'recall', `${SC.true_positive} of ${SC.true_positive + SC.false_negative} real duplicates`)}
        ${kpi(num(SC.f1), 'F1', `${SC.answered} of ${SC.review_pairs} pairs answered`)}
        ${kpi(`${Math.round((SC.needs_human_rate || 0) * 100)}%`, 'needs_human',
          `${SC.abstained} pairs sent to a person`)}
        ${kpi(`${SC.seconds_last_run ?? '—'} s`, 'last run',
          `${SC.asked_last_run ?? 0} calls at ${SC.tok_per_s ?? '—'} tok/s`)}
      </div>
      <p class="lead" style="margin-top:18px"><b>The counterfactual.</b> Rules alone treat the
        whole review band as new and import it. On this data that admits
        <b>${admitted}</b> duplicate ${admitted === 1 ? 'company' : 'companies'} into master
        data${SC.counterfactual.companies.length
          ? ` — ${S.esc(SC.counterfactual.companies.join(', '))}` : ''}. The model caught
        ${SC.true_positive} of them and got ${SC.false_positive + SC.false_negative} pairs wrong.</p>
      <p class="lead"><b>Being honest about a 3B model on CPU.</b> ${SC.review_pairs} labelled
        pairs is a golden set, not a benchmark, and a perfect score on it means the band is
        narrow, not that the model is clever. It abstains on
        ${Math.round((SC.needs_human_rate || 0) * 100)}% of the band, which is the point rather
        than a defect: those records are held, not guessed at. It generates at
        ${SC.tok_per_s ?? '—'} tokens a second where the last run happened and answers a few dozen
        pairs a load in ${SC.seconds_last_run ?? '—'} seconds of wall clock. It is a tiebreaker.
        The matching is still the rules' job.</p>`;}},
];
