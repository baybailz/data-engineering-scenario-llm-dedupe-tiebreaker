-- Deliverable 4: the audit trail. One row per call the pipeline made to the
-- model, with the pair it was asked about, the answer, the sentence behind
-- the answer, the model and prompt version that produced it, and how long it
-- took. Nothing on the page is a verdict you cannot trace back to a call.
--
-- The spine is the seed, not the band: a call that was made stays on the
-- record even if a later load moves the pair out of the review band.

with llm_verdicts as (
    select * from {{ ref('llm_verdict') }}
),

pair_context as (
    select * from {{ ref('trn_pair_band') }}
)

select
    llm_verdicts.pair_key,
    pair_context.record_key,
    pair_context.source_file,
    pair_context.company_name,
    pair_context.address_1,
    pair_context.matched_side,
    pair_context.matched_name,
    pair_context.matched_address,
    round(pair_context.name_sim, 3) as name_similarity,
    round(pair_context.addr_sim, 3) as address_similarity,
    pair_context.band_reason,
    llm_verdicts.verdict,
    llm_verdicts.confidence,
    llm_verdicts.reason,
    llm_verdicts.model,
    llm_verdicts.prompt_version,
    llm_verdicts.latency_ms,
    llm_verdicts.decided_at,
    current_timestamp as dbt_run_timestamp
from llm_verdicts
left join pair_context
    on llm_verdicts.pair_key = pair_context.pair_key
order by llm_verdicts.pair_key
