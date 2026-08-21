-- Deliverable 1: the duplicate report, one row per suspect pair, with the
-- band it fell in and who called it. A row colliding with master data and
-- three earlier purchased rows appears four times here. dim_record_status is
-- the record-grained view.

select
    pair_key,
    record_key,
    source_file,
    company_name,
    address_1,
    matched_side,
    matched_id,
    matched_name,
    matched_address,
    round(name_sim, 3) as name_similarity,
    round(addr_sim, 3) as address_similarity,
    phone_match,
    domain_match,
    pair_band,
    band_reason,
    decided_by,
    llm_confidence,
    llm_reason,
    current_timestamp as dbt_run_timestamp
from {{ ref('trn_pair_verdict') }}
where pair_verdict = 'duplicate'
order by record_key, matched_id
