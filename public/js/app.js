const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const STATUS = {
  verified:   ['Verified', '✓'],
  human:      ['Checked by you', '✓'],
  stale:      ['Outdated', '◷'],
  review:     ['Low confidence', '!'],
  mismatch:   ['Mix-up?', '⇄'],
  unverified: ['Unverified', '✕']
};
const EXCLUDED = ['mismatch', 'unverified'];
const STAGES = ['collect', 'verify', 'analyse', 'advise'];
const state = { city: '', business: '', claims: [], notFound: [], analysis: null, advice: null };

// ---------- helpers ----------
function setStage(name, finished = false) {
  const idx = STAGES.indexOf(name);
  document.querySelectorAll('.pipeline li').forEach((li, i) => {
    li.classList.toggle('done', i < idx || (finished && i === idx));
    li.classList.toggle('active', i === idx && !finished);
  });
}
function showError(msg) { const e = $('#error'); e.hidden = !msg; e.textContent = msg || ''; }
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
const chip = s => `<i class="chip s-${s}">${STATUS[s][1]} ${STATUS[s][0]}</i>`;
const meter = c => `<span class="meter ${esc(c)}" aria-hidden="true"><i></i><i></i><i></i></span>${esc(c)}`;
const refs = ids => ids?.length ? `<span class="refs">Based on ${ids.map(esc).join(', ')}</span>` : '';

// ---------- renderers ----------
function renderTable() {
  const rows = state.claims.map(c => `
    <tr class="${EXCLUDED.includes(c.status) ? 'out' : ''}">
      <td>${esc(c.id)}</td>
      <td class="comp">${esc(c.competitor)}</td>
      <td>${esc(c.category)}</td>
      <td class="claim">${esc(c.claim)}<br><span class="type ${esc(c.type)}">${esc(c.type)}</span></td>
      <td class="src">${c.source_url ? `<a href="${esc(c.source_url)}" target="_blank" rel="noopener">${esc(c.source_title || c.source_url)}</a>` : 'None'}<small>${esc(c.source_date || 'date unknown')}</small></td>
      <td title="${esc(c.confidence_reason)}">${meter(c.confidence)}</td>
      <td>${chip(c.status)}${c.status !== 'human' && c.source_url ? `<button class="mark" data-id="${esc(c.id)}">I checked this</button>` : ''}</td>
    </tr>`).join('');
  $('#tab-table').innerHTML = `
    <div class="tablewrap"><table>
      <thead><tr><th>ID</th><th>Competitor</th><th>Topic</th><th>Claim</th><th>Source</th><th>Confidence</th><th>Verification</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${state.notFound.length ? `<p class="notfound"><b>Could not be sourced:</b> ${state.notFound.map(esc).join('; ')}. These need human research.</p>` : ''}`;
}

function renderAnalysis() {
  const a = state.analysis;
  if (!a) { $('#tab-analysis').innerHTML = '<p class="pending">Analysis will appear once claims are verified.</p>'; return; }
  const col = (cls, title, sub, items, extra = () => '') =>
    `<div class="col ${cls}"><h3>${title}</h3><p class="sub">${sub}</p><ul>${(items || []).map(i => `<li>${esc(i.text)}${extra(i)}${refs(i.claim_ids)}</li>`).join('') || '<li>None found.</li>'}</ul></div>`;
  $('#tab-analysis').innerHTML = `
    <p class="lede">${esc(a.summary)}</p>
    <h3>Facts, inferences and opinions</h3>
    <div class="cols">
      ${col('fact', 'Facts', 'Stated in a source', a.facts)}
      ${col('inf', 'Inferences', 'Our reasoning. Test the assumption.', a.inferences, i => `<span class="refs">Assumes: ${esc(i.assumption)}</span>`)}
      ${col('opi', 'Opinions', 'Reviewer or writer views', a.opinions)}
    </div>
    <h3>Customer sentiment</h3>
    <ul class="list">${(a.sentiment_themes || []).map(t => `<li>${esc(t.theme)} <i class="chip ${t.polarity === 'negative' ? 's-mismatch' : t.polarity === 'positive' ? 's-verified' : 's-review'}">${esc(t.polarity)}</i>${refs(t.claim_ids)}</li>`).join('') || '<li>No themes found.</li>'}</ul>
    <h3>Gaps competitors leave open</h3>
    <ul class="list">${(a.gaps || []).map(g => `<li>${esc(g.gap)}${refs(g.claim_ids)}</li>`).join('') || '<li>No gaps found.</li>'}</ul>
    <h3>Outdated or biased information</h3>
    <ul class="list neg">${(a.bias_flags || []).map(b => `<li>${esc(b.issue)}${refs(b.claim_ids)}</li>`).join('') || '<li>Nothing flagged.</li>'}</ul>`;
}

function renderAdvice() {
  const d = state.advice;
  if (!d) { $('#tab-advice').innerHTML = '<p class="pending">Recommendations will appear after the analysis.</p>'; return; }
  const humanCount = (d.recommendations || []).filter(r => r.needs_human_research).length;
  $('#tab-advice').innerHTML = `
    <p class="headline">${esc(d.headline)}</p>
    <p class="stat"><b>${humanCount}</b> of ${(d.recommendations || []).length} decisions need human research before you act.</p>
    ${(d.recommendations || []).map(r => `
      <article class="rec">
        <div><span class="tag">${esc(r.decision)}</span><br>${meter(r.confidence)}</div>
        <div>
          <p><b>${esc(r.recommendation)}</b></p>
          <p class="why">${esc(r.why)}${refs(r.basis_claim_ids)}</p>
          ${r.needs_human_research ? `<div class="human"><b>Needs a person:</b> ${esc(r.human_research)}</div>` : '<div class="auto">✓ Safe to act on the evidence above</div>'}
        </div>
      </article>`).join('')}`;
}

function renderLog() {
  const n = s => state.claims.filter(c => c.status === s).length;
  const used = state.claims.filter(c => !EXCLUDED.includes(c.status)).length;
  $('#tab-log').innerHTML = `
    <div class="logbar">
      <button class="btn" id="csvBtn">Download as CSV</button>
      <button class="btn" id="rerunBtn">Re-run analysis with my checks</button>
      <span class="stat"><b>${used}</b> of ${state.claims.length} claims used. Verified ${n('verified') + n('human')}, outdated ${n('stale')}, low confidence ${n('review')}, excluded ${n('mismatch') + n('unverified')}.</span>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>ID</th><th>Competitor</th><th>Status</th><th>What the checks found</th></tr></thead>
      <tbody>${state.claims.map(c => `<tr><td>${esc(c.id)}</td><td class="comp">${esc(c.competitor)}</td><td>${chip(c.status)}</td><td><ul class="notes">${(c.notes || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></td></tr>`).join('')}</tbody></table></div>`;
}

function renderAll() { renderTable(); renderAnalysis(); renderAdvice(); renderLog(); }

// ---------- pipeline ----------
async function runAnalysisAndAdvice() {
  setStage('analyse'); state.analysis = null; state.advice = null; renderAnalysis(); renderAdvice();
  const a = await api('/api/analyse', { city: state.city, business: state.business, claims: state.claims });
  state.analysis = a.analysis; renderAnalysis();
  setStage('advise');
  state.advice = await api('/api/advise', { city: state.city, business: state.business, analysis: state.analysis });
  renderAdvice(); setStage('advise', true);
}

$('#briefForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#runBtn'); btn.disabled = true; btn.textContent = 'Researching...'; showError('');
  state.city = $('#city').value.trim(); state.business = $('#business').value.trim();
  const competitors = $('#competitors').value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 5);
  const focus = [...document.querySelectorAll('fieldset input:checked')].map(i => i.value);
  $('#deskTitle').textContent = `${state.business} in ${state.city}`;
  $('#empty').hidden = true; $('#results').hidden = false; selectTab('table');
  $('#tab-table').innerHTML = '<p class="pending">Searching the web for sourced claims. This can take a minute.</p>';
  renderAnalysis(); renderAdvice(); $('#tab-log').innerHTML = '';
  try {
    setStage('collect');
    const c = await api('/api/collect', { city: state.city, business: state.business, competitors, focus });
    state.claims = c.claims; state.notFound = c.not_found;
    setStage('verify'); renderAll(); await sleep(700);
    await runAnalysisAndAdvice();
  } catch (err) { showError(err.message); document.querySelectorAll('.pipeline li').forEach(li => li.classList.remove('active')); }
  btn.disabled = false; btn.textContent = 'Run research';
});

// ---------- interactions ----------
function selectTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach(p => p.hidden = p.id !== `tab-${name}`);
}
document.querySelector('.tabs').addEventListener('click', e => { if (e.target.dataset.tab) selectTab(e.target.dataset.tab); });

document.addEventListener('click', async e => {
  if (e.target.classList.contains('mark')) {
    const c = state.claims.find(x => x.id === e.target.dataset.id);
    c.status = 'human'; c.notes.push('You opened the source and confirmed the claim.');
    renderTable(); renderLog();
  }
  if (e.target.id === 'rerunBtn') {
    showError(''); try { await runAnalysisAndAdvice(); selectTab('advice'); } catch (err) { showError(err.message); }
  }
  if (e.target.id === 'csvBtn') {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['id', 'competitor', 'category', 'claim', 'type', 'source_url', 'source_date', 'confidence', 'status', 'checks'];
    const csv = [head.join(','), ...state.claims.map(c => [c.id, c.competitor, c.category, c.claim, c.type, c.source_url, c.source_date, c.confidence, c.status, (c.notes || []).join(' | ')].map(q).join(','))].join('\n');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'verification-log.csv' });
    a.click();
  }
});
