-- How the tiebreak step behaved, by band. Operational only: this counts
-- what the model said and what it cost. Whether it was right is scored in
-- scripts/scenario.py against golden/review_pairs.json, because the truth
-- lives in a file a human wrote, not in the warehouse.

with review_pairs as (
    select * from {{ ref('trn_pair_verdict') }}
    where pair_band = 'review'
),

call_cost as (
    select
        pair_key,
        latency_ms,
        model,
        prompt_version
    from {{ ref('dim_llm_verdict') }}
)

select
    review_pairs.band_reason,
    count(*) as pairs,
    count(*) filter (where review_pairs.pair_verdict = 'duplicate') as verdict_duplicate,
    count(*) filter (where review_pairs.pair_verdict = 'new') as verdict_new,
    count(*) filter (where review_pairs.pair_verdict = 'needs_human') as verdict_needs_human,
    count(*) filter (where review_pairs.decided_by = 'human') as decided_by_human,
    round(avg(review_pairs.llm_confidence), 2) as avg_confidence,
    cast(round(avg(call_cost.latency_ms)) as bigint) as avg_latency_ms,
    max(call_cost.model) as model_tag,
    max(call_cost.prompt_version) as prompt_version,
    current_timestamp as dbt_run_timestamp
from review_pairs
left join call_cost
    on review_pairs.pair_key = call_cost.pair_key
group by review_pairs.band_reason
order by review_pairs.band_reason
