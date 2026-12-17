require('dotenv').config();
const express = require('express');
const path = require('path');
const { SYSTEM, collectPrompt, analysePrompt, advisePrompt } = require('./prompts');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = Number(process.env.PORT || 3000);
const STALE_MONTHS = Number(process.env.STALE_MONTHS || 18);
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const PARALLEL_URL = 'https://api.parallel.ai/v1/search';
const EXA_URL = 'https://api.exa.ai/search';

function requireKey(name) {
  const value = process.env[name];
  if (!value || value.startsWith('put_your_') || value.includes('your-key-here')) {
    throw new Error(`${name} is missing. Add your real key to .env and restart Scout.`);
  }
  return value;
}

async function postJSON(url, headers, body, provider) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000)
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error(`${provider} returned an unreadable response (HTTP ${response.status}).`); }
  if (!response.ok) {
    const detail = data.error?.message || data.message || data.detail || raw.slice(0, 300);
    throw new Error(`${provider} API error ${response.status}: ${detail}`);
  }
  return data;
}

// Groq primary model with automatic fallback if the primary request fails.
async function callGroq({ user, maxTokens = 5000 }) {
  const key = requireKey('GROQ_API_KEY');
  const primary = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';
  const fallback = process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-120b';
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: user }
  ];

  let firstError;
  for (const model of [...new Set([primary, fallback])]) {
    try {
      const data = await postJSON(GROQ_URL, { authorization: `Bearer ${key}` }, {
        model,
        messages,
        temperature: 0.2,
        max_completion_tokens: maxTokens,
        response_format: { type: 'json_object' },
        ...(model === 'qwen/qwen3.8-27b' ? { reasoning_effort: 'medium' } : {})
      }, `Groq (${model})`);
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error(`Groq (${model}) returned an empty response.`);
      return { content, model };
    } catch (error) {
      if (!firstError) firstError = error;
      console.error(`[Groq] ${model} failed: ${error.message}`);
    }
  }
  throw new Error(`Both Groq models failed. Primary: ${firstError?.message || 'unknown error'}`);
}

function parseJSON(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(cleaned); }
  catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('Groq did not return valid JSON. Please run the research again.');
  }
}

// Parallel Search: ranked web URLs and excerpts for broad live research.

async function searchParallel(query, objective) {
  const key = requireKey('PARALLEL_API_KEY');

  const data = await postJSON(PARALLEL_URL, { 'x-api-key': key }, {
    objective,
    search_queries: [query],
    mode: 'fast',
    advanced_settings: {
      max_results: 2,
      excerpt_settings: { max_chars_per_result: 1000 }
    }
  }, 'Parallel');

  return (data.results || []).map(r => ({
    provider: 'Parallel',
    title: r.title || r.name || '',
    url: r.url || r.link || '',
    date: r.published_date || r.publishedDate || r.date || '',
    excerpt: (
      Array.isArray(r.excerpts)
        ? r.excerpts.join('\n')
        : (r.excerpt || r.snippet || r.description || '')
    ).slice(0, 500)
  })).filter(r => r.url);
}


// Exa: semantic retrieval plus page highlights for evidence-rich synthesis.

async function searchExa(query, objective) {
  const key = requireKey('EXA_API_KEY');

  const data = await postJSON(EXA_URL, { 'x-api-key': key }, {
    query: `${query}. ${objective}`,
    type: 'auto',
    numResults: 2,
    contents: { highlights: true }
  }, 'Exa');

  return (data.results || []).map(r => ({
    provider: 'Exa',
    title: r.title || '',
    url: r.url || '',
    date: r.publishedDate || r.published_date || '',
    excerpt: (
      Array.isArray(r.highlights)
        ? r.highlights.join('\n')
        : (r.text || r.summary || '')
    ).slice(0, 500)
  })).filter(r => r.url);
}


const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function monthsOld(dateStr) {
  const m = String(dateStr || '').match(/(\d{4})(?:-(\d{2}))?/);
  if (!m) return null;
  const then = new Date(Number(m[1]), m[2] ? Number(m[2]) - 1 : 6, 1);
  return (Date.now() - then) / (1000 * 60 * 60 * 24 * 30.4);
}


function verify(claim, sources, competitors) {
  const notes = [];

  const src = sources.find(s =>
    String(s.url || '').replace(/\/$/, '') ===
    String(claim.source_url || '').replace(/\/$/, '')
  );

  const match = competitors.find(c =>
    norm(c) === norm(claim.competitor)
  );

  let status = 'unverified';

  // 1. Check whether a source URL was supplied and retrieved.
  if (!claim.source_url) {
    notes.push('No source URL given.');
  } else if (!src) {
    notes.push('URL was not returned by Parallel or Exa.');
  } else {
    notes.push(`Source URL was returned by ${src.provider}.`);
  }

  // 2. Check whether the source appears to refer to this competitor.
  if (!match) {
    status = 'mismatch';
    notes.push('Competitor name is not on your competitor list.');
  } else if (src) {
    const sourceText = norm(
      `${src.url} ${src.title} ${src.excerpt}`
    );

    const nameParts = match
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(word => word.length > 2);

    const exactName = sourceText.includes(norm(match));

    const namePartsMatch =
      nameParts.length > 0 &&
      nameParts.every(word => sourceText.includes(norm(word)));

    if (!exactName && !namePartsMatch) {
      status = 'mismatch';
      notes.push(
        `Source may not refer to "${match}". Possible company mix-up.`
      );
    } else {
      // 3. Check whether the retrieved excerpt contains claim evidence.
      const evidenceText = norm(
        `${src.title} ${src.excerpt}`
      );

      const claimText = String(claim.claim || '');

      const numbers = claimText.match(/\d+(?:\.\d+)?/g) || [];

      const missingNumbers = numbers.filter(number =>
        !evidenceText.includes(norm(number))
      );

      const stopWords = new Set([
        'the', 'and', 'for', 'with', 'from', 'that',
        'this', 'their', 'they', 'them', 'into', 'across',
        'offers', 'offer', 'provides', 'provide', 'based',
        'starts', 'start', 'per', 'has', 'have', 'are',
        'was', 'were', 'its', 'can', 'not'
      ]);

      const keywords = claimText
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(word =>
          word.length >= 4 && !stopWords.has(word)
        );

      const uniqueKeywords = [...new Set(keywords)];

      const matchedKeywords = uniqueKeywords.filter(word =>
        evidenceText.includes(norm(word))
      );

      const requiredMatches = Math.min(3, uniqueKeywords.length);

      const enoughKeywords =
        matchedKeywords.length >= requiredMatches;

      if (missingNumbers.length > 0) {
        status = 'unverified';
        notes.push(
          `The source excerpt does not contain these claim numbers: ${missingNumbers.join(', ')}.`
        );
      } else if (!enoughKeywords) {
        status = 'unverified';
        notes.push(
          'The source excerpt does not contain enough matching details to support this claim.'
        );
      } else {
        status = 'review';
        notes.push(
          'The source excerpt contains matching details, but a person must confirm that it supports the complete claim.'
        );
      }
    }
  }

  // 4. Check source age.
  const age = monthsOld(claim.source_date) ?? monthsOld(src?.date);

  if (age === null) {
    notes.push('Source publication date unknown.');
  } else if (age > STALE_MONTHS) {
    if (status === 'review') status = 'stale';
    notes.push(`Source is about ${Math.round(age)} months old.`);
  }

  // 5. Flag low-confidence claims.
  if (claim.confidence === 'low' && status === 'review') {
    notes.push('Model reported low confidence.');
  }

  return { ...claim, status, notes };
}


const wrap = fn => (req, res) => fn(req, res).catch(err => {
  console.error(err.stack || err.message);
  res.status(500).json({ error: err.message || 'Unexpected server error.' });
});

// Live provider diagnostics. This endpoint makes small test requests and
// reports configuration/authentication/connectivity separately from research.
async function testGroqModel(model) {
  const key = requireKey('GROQ_API_KEY');
  const data = await postJSON(GROQ_URL, { authorization: `Bearer ${key}` }, {
    model,
    messages: [{ role: 'user', content: 'Reply with exactly: SCOUT_OK' }],
    temperature: 0,
    max_completion_tokens: 256,
    ...(model === 'qwen/qwen3.8-27b' ? { reasoning_effort: 'low' } : {})
  }, `Groq (${model})`);
  return { ok: Boolean(data.choices?.[0]?.message?.content), model, response: data.choices?.[0]?.message?.content || '' };
}

async function runProviderCheck(name, fn) {
  try {
    const details = await fn();
    return { status: 'connected', ok: true, ...details };
  } catch (error) {
    return { status: 'error', ok: false, error: error.message };
  }
}

app.get('/api/health', wrap(async (req, res) => {
  const [groqPrimary, groqFallback, parallel, exa] = await Promise.all([
    runProviderCheck('Groq primary', () => testGroqModel(process.env.GROQ_MODEL || 'qwen/qwen3.8-27b')),
    runProviderCheck('Groq fallback', () => testGroqModel(process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-120b')),
    runProviderCheck('Parallel', async () => {
      const key = requireKey('PARALLEL_API_KEY');
      const data = await postJSON(PARALLEL_URL, { 'x-api-key': key }, {
        objective: 'Find the official website for OpenAI.',
        search_queries: ['OpenAI official website'],
        mode: 'fast',
        advanced_settings: { max_results: 1, excerpt_settings: { max_chars_per_result: 300 } }
      }, 'Parallel');
      return { results: (data.results || []).length };
    }),
    runProviderCheck('Exa', async () => {
      const key = requireKey('EXA_API_KEY');
      const data = await postJSON(EXA_URL, { 'x-api-key': key }, {
        query: 'OpenAI official website', type: 'auto', numResults: 1
      }, 'Exa');
      return { results: (data.results || []).length };
    })
  ]);

  const providers = {
    groq: { status: groqPrimary.ok ? 'connected' : 'error', primary: groqPrimary, fallback: groqFallback },
    parallel,
    exa
  };
  const allOk = groqPrimary.ok && groqFallback.ok && parallel.ok && exa.ok;
  res.status(200).json({ ok: allOk, checkedAt: new Date().toISOString(), providers });
}));

app.post('/api/collect', wrap(async (req, res) => {
  const { city, business, competitors, focus } = req.body;
  if (!city || !business || !Array.isArray(competitors) || !competitors.length) {
    return res.status(400).json({ error: 'Business prompt, launch location and at least one competitor are required.' });
  }
  requireKey('GROQ_API_KEY'); requireKey('PARALLEL_API_KEY'); requireKey('EXA_API_KEY');
  const topics = focus?.length ? focus : ['pricing', 'features', 'sentiment', 'gaps'];
  
  // Query each named competitor on both independent search providers.
  const batches = await Promise.all(
    competitors.slice(0, 5).map(async competitor => {

      const objectives = `
Research ${competitor} specifically, a competitor in the
${business} market in ${city}, India.

Find evidence specifically about ${competitor}:
- Official products and services
- Pricing, subscriptions and delivery fees
- App and customer-facing features
- Customer reviews and sentiment
- Strengths, weaknesses and market positioning

Prioritise official company pages, pricing pages,
credible news articles and review platforms.

Do not return generic market information as evidence
about ${competitor}.
Return source URLs and publication dates where available.
`;

      const query = `
"${competitor}" ${city} India
${business} official website pricing products
services customer reviews
`;

      const results = await Promise.allSettled([
        searchParallel(query, objectives),
        searchExa(query, objectives)
      ]);

      const found = [];
      const errors = [];

      for (const result of results) {
        if (result.status === 'fulfilled') {
          found.push(...result.value);
        } else {
          errors.push(result.reason.message);
        }
      }

      if (!found.length && errors.length) {
        throw new Error(
          `Search failed for ${competitor}: ${errors.join(' | ')}`
        );
      }

      return { competitor, sources: found };
    })
  );


  const allSources = batches.flatMap(b => b.sources);
  const uniqueSources = [...new Map(allSources.map(s => [s.url, s])).values()];
  if (!uniqueSources.length) throw new Error('Parallel and Exa did not return any usable source URLs. Check your API keys and search quotas.');

  const result = await callGroq({
    user: collectPrompt({ city, business, competitors: competitors.slice(0, 5), focus: topics, sources: batches }),
    maxTokens: 7000
  });
  const parsed = parseJSON(result.content);
  const claims = (parsed.claims || []).map((claim, i) => verify({ id: `c${i + 1}`, ...claim }, uniqueSources, competitors));
  res.json({
    claims,
    not_found: parsed.not_found || [],
    sourcesSearched: uniqueSources.length,
    providers: ['Parallel', 'Exa'],
    model: result.model
  });
}));

app.post('/api/analyse', wrap(async (req, res) => {
  const { city, business, claims } = req.body;
  if (!Array.isArray(claims)) return res.status(400).json({ error: 'Claims are required for analysis.' });
  const usable = claims.filter(c => ['verified', 'stale', 'review', 'human'].includes(c.status))
    .map(({ id, competitor, category, claim, type, confidence, status, source_title, source_date }) => ({ id, competitor, category, claim, type, confidence, status, source_title, source_date }));
  if (!usable.length) return res.status(400).json({ error: 'No claims passed verification, so there is nothing safe to analyse. Check the sources or collect again.' });
  const result = await callGroq({ user: analysePrompt({ city, business, claims: usable, excluded: claims.length - usable.length }), maxTokens: 5000 });
  res.json({ analysis: parseJSON(result.content), used: usable.length, excluded: claims.length - usable.length, model: result.model });
}));

app.post('/api/advise', wrap(async (req, res) => {
  const { city, business, analysis } = req.body;
  if (!analysis) return res.status(400).json({ error: 'Analysis is required before recommendations can be generated.' });
  const result = await callGroq({ user: advisePrompt({ city, business, analysis }), maxTokens: 5000 });
  res.json({ ...parseJSON(result.content), model: result.model });
}));

app.listen(PORT, () => console.log(`Scout running at http://localhost:${PORT}`));
