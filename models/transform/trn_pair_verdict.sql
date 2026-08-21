-- One verdict per candidate pair, and who reached it.
--   rules   the auto bands. Never overridden by anything below.
--   human   a steward closed the queue item. Beats the model.
--   llm     the model answered a review pair the steward has not touched.
-- A review pair with no answer at all is needs_human, not new: silence is
-- never taken as permission to import.

with banded_pairs as (
    select * from {{ ref('trn_pair_band') }}
),

llm_verdicts as (
    select * from {{ ref('llm_verdict') }}
),

steward_verdicts as (
    select * from {{ ref('steward_verdict') }}
)

select
    banded_pairs.pair_key,
    banded_pairs.record_key,
    banded_pairs.source_file,
    banded_pairs.company_name,
    banded_pairs.address_1,
    banded_pairs.matched_side,
    banded_pairs.matched_id,
    banded_pairs.matched_name,
    banded_pairs.matched_address,
    banded_pairs.name_sim,
    banded_pairs.addr_sim,
    banded_pairs.phone_match,
    banded_pairs.domain_match,
    banded_pairs.pair_band,
    banded_pairs.band_reason,
    llm_verdicts.verdict as llm_verdict,
    llm_verdicts.confidence as llm_confidence,
    llm_verdicts.reason as llm_reason,
    steward_verdicts.verdict as steward_verdict,
    steward_verdicts.steward,
    case
        when banded_pairs.pair_band = 'auto_duplicate' then 'duplicate'
        when banded_pairs.pair_band = 'auto_new' then 'new'
        when steward_verdicts.verdict is not null then steward_verdicts.verdict
        else coalesce(llm_verdicts.verdict, 'needs_human')
    end as pair_verdict,
    case
        when banded_pairs.pair_band <> 'review' then 'rules'
        when steward_verdicts.verdict is not null then 'human'
        else 'llm'
    end as decided_by,
    current_timestamp as dbt_run_timestamp
from banded_pairs
left join llm_verdicts
    on banded_pairs.pair_key = llm_verdicts.pair_key
left join steward_verdicts
    on banded_pairs.pair_key = steward_verdicts.pair_key
