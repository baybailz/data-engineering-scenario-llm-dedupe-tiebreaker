/* Console tabs for this scenario.
   tabs:    [{key, label, count()}]  in display order
   render:  {key: () => html}        S.tablePanel / S.incomingPanel are generic
   afterRun(action) -> tab key to show when a run finishes
   toast(action, before, after) -> message after a run

   The scorecard tab reads docs/data/scorecard.json, which scripts/scenario.py
   writes through the extra() hook. slides.js declares and fetches it. */
'use strict';

// SC / BANDS / TB are declared and fetched in slides.js, which loads first.

// Rows that arrived in the last run get a flash. Every render of the company
// tab remembers the ids it drew, so the run that follows knows what is new.
let seenIds = null, freshIds = new Set();

const VBADGE = {duplicate: 'b-dup', new: 'b-new', needs_human: 'b-hold'};
const DBADGE = {rules: 'b-crm', llm: 'b-llm', human: 'b-human'};
const pct = v => v == null ? '—' : `${Math.round(v * 100)}%`;

function panelCompany(){
  // dim_company is incremental, so the merge decides physical order.
  // The dimension reads by id.
  const rows = [...(S.D.tables.dim_company || [])].sort((a, b) => a.company_id - b.company_id);
  const sid = 'search_dim_company';
  const q = (S.searchState[sid] || '').trim().toLowerCase();
  const body = rows
    .filter(c => !q || `${c.company_name} ${c.address} ${c.city} ${c.website}`.toLowerCase().includes(q))
    .map(c => `
    <tr${freshIds.has(c.company_id) ? ' class="rownew"' : ''}>
      <td class="num mono faded">${S.esc(c.company_id)}</td>
      <td><b>${S.esc(c.company_name)}</b></td>
      <td>${S.esc(c.address)}<span class="sub2">${S.esc(c.city)}, ${S.esc(c.state)} ${S.esc(c.zip ?? '')}</span></td>
      <td class="mono faded">${S.esc(c.phone_number ?? '—')}</td>
      <td class="faded">${S.esc(c.website ?? '—')}</td>
      <td><span class="mono faded">${S.esc(c.source)}</span>
          ${c.source_record_key ? `<span class="sub2 mono">${S.esc(c.source_record_key)}</span>` : ''}</td>
    </tr>`).join('');
  seenIds = new Set(rows.map(c => c.company_id));
  return `<div class="card">
    <div class="cardhead"><h2 class="mono">dim_company</h2>
      <span class="hint">master plus every imported row · nothing held for review is here</span>
      <span class="spacer"></span>${S.searchBox(sid, S.searchState[sid] || '', 'search companies…')}</div>
    ${body ? S.tableHTML(['ID', 'Company', 'Address', 'Phone', 'Website', 'Source'], body)
           : '<div class="empty">No companies match that search.</div>'}
  </div>`;
}

function panelIncoming(){
  if (!S.D.next?.name) {
    return `<div class="card"><div class="empty">
      <div class="big">✦</div>
      <b>All company files are loaded.</b><br>
      <span>${S.fmtN(S.D.summary.companies_total)} companies in the CRM.</span><br>
      <button class="btn btn-primary" id="resetBtn2">Reset the demo ↺</button>
    </div></div>`;
  }
  const rows = S.D.next.rows.map((r, i) => `
    <tr>
      <td class="num faded">${i + 1}</td>
      <td><b>${S.esc(r.company_name)}</b></td>
      <td>${S.esc([r.address_1, r.address_2, r.address_3].filter(Boolean).join(' · '))}
          <span class="sub2">${S.esc(r.city)}, ${S.esc(r.state)} ${S.esc(r.zip)}</span></td>
      <td class="mono faded">${S.esc(r.primary_phone_number || '—')}</td>
      <td class="faded">${S.esc(r.website || '—')}</td>
    </tr>`).join('');
  return `<div class="card">
    <div class="cardhead"><h2><span class="mono">incoming/${S.esc(S.D.next.name)}.csv</span></h2>
      <span class="hint">raw company data, not yet imported</span></div>
    ${S.tableHTML(['#', 'Company', 'Address', 'Phone', 'Website'], rows)}
    <div class="loadbar">${S.runButton('loadBtn')}</div>
  </div>`;
}

function panelDupes(){
  const dupes = S.D.tables.dim_company_duplicates || [];
  const records = new Set(dupes.map(d => d.record_key)).size;
  const byModel = dupes.filter(d => d.decided_by === 'llm').length;
  const rows = dupes.map(r => `
    <tr${r.decided_by !== 'rules' ? ' class="rowdup"' : ''}>
      <td class="mono faded">${S.esc(r.record_key)}</td>
      <td><b>${S.esc(r.company_name)}</b><span class="sub2">${S.esc(r.address_1 ?? '')}</span></td>
      <td>${S.esc(r.matched_name)}<span class="sub2">${S.esc(r.matched_address ?? '')}</span></td>
      <td>${S.meter(r.name_similarity)}</td>
      <td>${S.meter(r.address_similarity)}</td>
      <td><span class="badge ${DBADGE[r.decided_by] || 'b-crm'}">${S.esc(r.decided_by)}</span>
          ${r.llm_reason ? `<span class="sub2">${S.esc(r.llm_reason)}</span>` : ''}</td>
    </tr>`).join('');
  return `<div class="card">
    <div class="cardhead"><h2 class="mono">dim_company_duplicates</h2>
      <span class="hint">${dupes.length} pairs across ${records} records · ${byModel} the rules could not call</span></div>
    ${dupes.length
      ? S.tableHTML(['Record', 'Purchased record', 'Matched against', 'Name sim', 'Addr sim', 'Decided by'], rows)
      : '<div class="empty"><div class="big">✓</div>No duplicate pairs yet.</div>'}
  </div>`;
}

function panelVerdicts(){
  const rows = S.D.tables.dim_llm_verdict || [];
  const sid = 'search_dim_llm_verdict';
  const q = (S.searchState[sid] || '').trim().toLowerCase();
  const shown = rows.filter(r => !q ||
    `${r.company_name} ${r.matched_name} ${r.verdict} ${r.reason}`.toLowerCase().includes(q));
  const body = shown.map(r => `
    <tr>
      <td class="mono faded">${S.esc(r.pair_key)}</td>
      <td><b>${S.esc(r.company_name ?? '—')}</b><span class="sub2">${S.esc(r.address_1 ?? '')}</span></td>
      <td>${S.esc(r.matched_name ?? '—')}<span class="sub2">${S.esc(r.matched_address ?? '')}</span></td>
      <td><span class="badge ${VBADGE[r.verdict] || 'b-crm'}">${S.esc(r.verdict)}</span>
          <span class="sub2 mono">${S.esc(r.latency_ms)} ms · ${S.esc(r.model ?? '')}</span></td>
      <td>${S.meter(r.confidence)}</td>
      <td>${S.esc(r.reason)}</td>
    </tr>`).join('');
  const total = rows.reduce((a, r) => a + (r.latency_ms || 0), 0);
  return `<div class="card">
    <div class="cardhead"><h2 class="mono">dim_llm_verdict</h2>
      <span class="hint">every call the pipeline made · ${rows.length} calls, ${(total / 1000).toFixed(1)} s of model time</span>
      <span class="spacer"></span>${S.searchBox(sid, S.searchState[sid] || '', 'search verdicts…')}</div>
    ${rows.length
      ? (shown.length ? S.tableHTML(['Pair', 'Purchased record', 'Compared against', 'Verdict', 'Confidence', 'Reason'], body)
                      : '<div class="empty">No verdicts match that search.</div>')
      : '<div class="empty"><div class="big">∅</div>No pair has needed the model yet.</div>'}
  </div>`;
}

function panelQueue(){
  const rows = S.D.tables.dim_review_queue || [];
  const records = new Set(rows.map(r => r.record_key)).size;
  const body = rows.map(r => `
    <tr>
      <td class="mono faded">${S.esc(r.pair_key)}</td>
      <td><b>${S.esc(r.company_name)}</b><span class="sub2">${S.esc(r.address_1 ?? '')}, ${S.esc(r.city ?? '')} ${S.esc(r.zip ?? '')}</span></td>
      <td>${S.esc(r.matched_name)}<span class="sub2">${S.esc(r.matched_address ?? '')}</span></td>
      <td>${S.meter(r.name_similarity)}<span class="sub2">${S.meter(r.address_similarity)}</span></td>
      <td>${S.esc(r.llm_reason)}<span class="sub2 mono">${S.esc(r.band_reason)}</span></td>
    </tr>`).join('');
  return `<div class="card">
    <div class="cardhead"><h2 class="mono">dim_review_queue</h2>
      <span class="hint">${rows.length} pairs on ${records} records · not imported, not thrown away</span></div>
    ${rows.length
      ? S.tableHTML(['Pair', 'Purchased record', 'Compared against', 'Name · address', 'Why it is here'], body)
      : '<div class="empty"><div class="big">✓</div>Nothing is waiting on a human.</div>'}
    <div class="loadbar"><span class="hint">A steward answers one of these by adding a row to
      <span class="mono">seeds/steward_verdict.csv</span>. A human answer beats the model and
      never beats the rules.</span></div>
  </div>`;
}

function panelScorecard(){
  if (!SC) {
    return `<div class="card"><div class="empty"><div class="big">∅</div>
      Scorecard not published yet. It lands with the next pipeline run
      (<span class="mono">docs/data/scorecard.json</span>).</div></div>`;
  }
  const stat = (label, value, sub) => `<div class="kpi"><div class="kpiv">${value}</div>
    <div class="kpil">${S.esc(label)}</div>${sub ? `<div class="kpis">${sub}</div>` : ''}</div>`;
  const num = v => v == null ? '—' : v.toFixed ? v.toFixed(2) : v;
  const rows = (SC.pairs || []).map(p => {
    const wrong = p.truth && p.verdict && p.verdict !== 'needs_human' && p.verdict !== p.truth;
    const abstain = !p.verdict || p.verdict === 'needs_human';
    return `<tr${wrong ? ' class="rowdup"' : ''}>
      <td class="mono faded">${S.esc(p.pair_key)}</td>
      <td><b>${S.esc(p.company_name)}</b><span class="sub2">vs ${S.esc(p.matched_name)}</span></td>
      <td><span class="badge ${VBADGE[p.truth] || 'b-crm'}">${S.esc(p.truth ?? 'unlabelled')}</span></td>
      <td><span class="badge ${VBADGE[p.verdict] || 'b-crm'}">${S.esc(p.verdict ?? '—')}</span></td>
      <td class="mono faded">${wrong ? 'wrong' : abstain ? 'abstained' : 'correct'}</td>
      <td>${S.esc(p.reason ?? '')}</td>
    </tr>`;
  }).join('');
  return `<div class="card">
    <div class="cardhead"><h2 class="mono">scorecard</h2>
      <span class="hint">${S.esc(SC.model ?? 'the model')} against
        <span class="mono">golden/review_pairs.json</span> · prompt ${S.esc(SC.prompt_version ?? '')}</span></div>
    <div class="kpirow">
      ${stat('precision', num(SC.precision), 'duplicate is the positive class')}
      ${stat('recall', num(SC.recall), `${SC.true_positive} of ${SC.true_positive + SC.false_negative} real duplicates`)}
      ${stat('F1', num(SC.f1), `${SC.answered} pairs answered`)}
      ${stat('needs_human', pct(SC.needs_human_rate), `${SC.abstained} of ${SC.review_pairs} pairs`)}
      ${stat('wrong answers', SC.false_positive + SC.false_negative, 'on the pairs it did answer')}
      ${stat('last run', `${SC.seconds_last_run ?? '—'} s`, `${SC.asked_last_run ?? 0} calls · ${SC.tok_per_s ?? '—'} tok/s`)}
    </div>
    <div class="loadbar"><span class="hint"><b>Rules only</b> would have treated the whole review
      band as new and imported it. That admits
      <b>${SC.counterfactual.records_admitted}</b> duplicate ${SC.counterfactual.records_admitted === 1 ? 'company' : 'companies'}
      into master data${SC.counterfactual.companies.length ? `: ${S.esc(SC.counterfactual.companies.join(', '))}` : ''}.</span></div>
    ${rows ? S.tableHTML(['Pair', 'Records', 'Truth', 'Model', 'Result', 'The model’s reason'], rows)
           : '<div class="empty">No review pairs at the current demo state.</div>'}
  </div>`;
}

// The interactive matcher. tryWidget() lives in slides.js, which loads first,
// so the slide and this tab are one widget with one piece of state.
function panelTryIt(){
  return tryWidget();
}

window.PANELS = {
  tabs: [
    {key:'incoming', label:'incoming/*.csv', count:() => S.D.next?.name ? S.D.next.rows.length : 0},
    {key:'company', label:'dim_company', count:() => (S.D.tables.dim_company || []).length},
    {key:'dupes', label:'dim_company_duplicates', count:() => (S.D.tables.dim_company_duplicates || []).length},
    {key:'verdicts', label:'dim_llm_verdict', count:() => (S.D.tables.dim_llm_verdict || []).length},
    {key:'queue', label:'dim_review_queue', count:() => (S.D.tables.dim_review_queue || []).length},
    {key:'scorecard', label:'scorecard', count:() => SC?.review_pairs || 0},
    {key:'tryit', label:'try it'},
  ],
  render: {incoming: panelIncoming, company: panelCompany, dupes: panelDupes,
           verdicts: panelVerdicts, queue: panelQueue, scorecard: panelScorecard,
           tryit: panelTryIt},
  afterRun: action => {
    // A pair asked from the widget lands one JSON file. Nothing else moved, so
    // the console stays where it was.
    if (action === 'tiebreak_pair') return 'tryit';
    const ids = (S.D.tables.dim_company || []).map(c => c.company_id);
    freshIds = seenIds ? new Set(ids.filter(id => !seenIds.has(id))) : new Set();
    window.reloadScenarioData();
    return action === S.CFG.actions.reset ? 'incoming' : 'verdicts';
  },
  toast: (action, before, after) => {
    if (action === 'tiebreak_pair') return 'The model answered your pair';
    if (action === S.CFG.actions.reset) return 'Demo reset ↺';
    const parts = [], add = (n, w) => {if (n > 0) parts.push(`<b>${n}</b> ${w}`);};
    add((after.companies_total ?? 0) - (before.companies_total ?? 0), 'new companies imported');
    add((after.duplicates_blocked ?? 0) - (before.duplicates_blocked ?? 0), 'duplicates blocked');
    add((after.needs_review ?? 0) - (before.needs_review ?? 0), 'records held for review');
    return parts.length ? parts.join(' · ') : 'Load complete';
  },
};
