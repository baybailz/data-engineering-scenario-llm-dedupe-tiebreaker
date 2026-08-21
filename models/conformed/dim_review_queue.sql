-- Deliverable 5: the steward's work list. One row per pair the model would
-- not call, on a record that nothing else resolved.
--
-- These records are not imported and they are not blocked. They sit here with
-- the scores, the model's own sentence, and the record they were compared
-- against, so answering one is a reading job rather than a query job.
-- A steward's answer goes back into seeds/steward_verdict.csv, which beats
-- the model on the next run.

with pair_verdicts as (
    select * from {{ ref('trn_pair_verdict') }}
),

parked_records as (
    select * from {{ ref('dim_record_status') }}
    where status = 'needs_review'
)

select
    pair_verdicts.pair_key,
    pair_verdicts.record_key,
    pair_verdicts.source_file,
    pair_verdicts.company_name,
    pair_verdicts.address_1,
    parked_records.city,
    parked_records.state,
    parked_records.zip,
    pair_verdicts.matched_side,
    pair_verdicts.matched_name,
    pair_verdicts.matched_address,
    round(pair_verdicts.name_sim, 3) as name_similarity,
    round(pair_verdicts.addr_sim, 3) as address_similarity,
    pair_verdicts.band_reason,
    pair_verdicts.llm_confidence,
    coalesce(pair_verdicts.llm_reason, 'no answer was recorded') as llm_reason,
    current_timestamp as dbt_run_timestamp
from pair_verdicts
inner join parked_records
    on pair_verdicts.record_key = parked_records.record_key
where pair_verdicts.pair_verdict = 'needs_human'
order by pair_verdicts.pair_key
