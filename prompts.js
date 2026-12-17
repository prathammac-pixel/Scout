// Three stages: COLLECT -> ANALYSE -> ADVISE.
// Web evidence is retrieved by Parallel + Exa; Groq only synthesizes the supplied evidence.

const SYSTEM = `You are Scout, a rigorous market-research analyst. Follow these rules:
1. Use ONLY the evidence supplied in the user message. You do not have permission to invent facts or source URLs.
2. Never state anything about a company without an evidence source. If evidence is missing, say "not found".
3. Never merge two companies, brands, branches or locations. If identity is uncertain, lower confidence and flag it.
4. Label every claim as fact (directly supported by a source), inference (reasoning from facts), or opinion (a reviewer's/writer's view).
5. Include the exact source URL from the supplied evidence for every factual claim. Never modify or fabricate URLs.
6. Include confidence (high, medium, low) and a short reason.
7. Treat search excerpts as evidence snippets, not proof of everything on a page. Do not overstate what they establish.
8. Respond with valid JSON only. No markdown fences or commentary.`;

const collectPrompt = ({ city, business, competitors, focus, sources }) => `STAGE 1 - COLLECT. Do not analyse or recommend yet.
Business concept: ${business}
Launch location: ${city}
Research ONLY these competitors: ${competitors.join(', ')}.
Topics: ${focus.join(', ')}.

The following live web evidence was retrieved from Parallel and Exa. Each record includes its provider, exact URL, title, date if available, and excerpt. Use only these records. Match every claim to the correct competitor and source. Prefer official pages for pricing/features and review platforms for sentiment.
${JSON.stringify(sources)}

Return JSON in this shape:
{"claims":[{"competitor":"exact name from supplied list","category":"pricing|features|sentiment|gaps","claim":"one specific statement supported by the excerpt","type":"fact|inference|opinion","source_url":"exact URL from supplied evidence","source_title":"exact supplied title","source_date":"YYYY-MM or YYYY or unknown","confidence":"high|medium|low","confidence_reason":"short reason tied to evidence quality"}],"not_found":["specific things that could not be sourced"]}
Give up to 3 useful claims per competitor. Do not force a claim when evidence is weak. Keep claims precise and traceable.`;

const analysePrompt = ({ city, business, claims, excluded }) => `STAGE 2 - ANALYSE.
Startup: ${business} in ${city}.
Use ONLY these claims that passed the source/identity checks (JSON):
${JSON.stringify(claims)}
${excluded} other claims were excluded. Do not recreate or replace them from memory.

Return JSON:
{"summary":"2-3 sentence overview","facts":[{"text":"","claim_ids":["c1"]}],"inferences":[{"text":"","claim_ids":["c1"],"assumption":"what must be true for this to hold"}],"opinions":[{"text":"","claim_ids":["c1"]}],"sentiment_themes":[{"theme":"","polarity":"positive|negative|mixed","claim_ids":[""]}],"gaps":[{"gap":"unmet need or weakness competitors leave open","claim_ids":[""]}],"bias_flags":[{"issue":"outdated, promotional, tiny sample, single-source, etc.","claim_ids":[""]}]}
Every item must cite claim_ids from the input. Facts must restate a claim, never extend it. Clearly label uncertainty.`;

const advisePrompt = ({ city, business, analysis }) => `STAGE 3 - ADVISE.
Startup: ${business} in ${city}.
Base recommendations ONLY on this analysis (JSON):
${JSON.stringify(analysis)}

Return JSON:
{"headline":"one sentence","recommendations":[{"decision":"pricing|positioning|features|launch-area|marketing","recommendation":"","why":"","basis_claim_ids":[""],"confidence":"high|medium|low","needs_human_research":true,"human_research":"if true: what a person should check and how"}]}
Give 4-6 recommendations when the evidence supports them; fewer is better than invented advice. Set needs_human_research to true whenever confidence is low, the basis is a single source, or the decision is expensive to reverse.`;

module.exports = { SYSTEM, collectPrompt, analysePrompt, advisePrompt };
