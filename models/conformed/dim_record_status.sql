-- Deliverable 2: one verdict per purchased record, and who reached it.
-- Spine is stage, not the transform: a record with no candidate pairs still
-- needs a verdict.
--
-- A record can collide with several things at once and it gets one status,
-- so its pairs are ranked and the first wins. matched_side sorts crm,
-- cross_file, within_file, and inside a side the rules outrank a steward and
-- a steward outranks the model.
--
-- Four things can happen. A duplicate pair wins. Failing that, an unanswered
-- review pair parks the record as needs_review: it is not imported and it is
-- not thrown away, it goes to a queue. Failing that, the record is new.

with pair_verdicts as (
    select * from {{ ref('trn_pair_verdict') }}
),

duplicate_match as (
    select
        record_key,
        matched_side,
        matched_id,
        matched_name,
        decided_by,
        row_number() over (
            partition by record_key
            order by
                matched_side asc,
                case decided_by when 'rules' then 1 when 'human' then 2 else 3 end,
                name_sim desc,
                matched_id asc
        ) as rn
    from pair_verdicts
    where pair_verdict = 'duplicate'
),

review_summary as (
    select
        record_key,
        count(*) as review_pairs,
        count(*) filter (where pair_verdict = 'needs_human') as unresolved_pairs,
        count(*) filter (where decided_by = 'human') as steward_pairs
    from pair_verdicts
    where pair_band = 'review'
    group by record_key
)

select
    stg_purchased_company.record_key,
    stg_purchased_company.source_file,
    stg_purchased_company.company_name,
    stg_purchased_company.address_1,
    stg_purchased_company.address_2,
    stg_purchased_company.address_3,
    stg_purchased_company.city,
    stg_purchased_company.state,
    stg_purchased_company.zip,
    stg_purchased_company.website,
    stg_purchased_company.primary_phone_number,
    stg_purchased_company.phone10,
    case
        when duplicate_match.matched_side = 'crm' then 'duplicate_of_crm'
        when duplicate_match.matched_side = 'within_file' then 'duplicate_within_file'
        when duplicate_match.matched_side = 'cross_file' then 'duplicate_cross_file'
        when coalesce(review_summary.unresolved_pairs, 0) > 0 then 'needs_review'
        else 'new'
    end as status,
    case
        when duplicate_match.record_key is not null then duplicate_match.decided_by
        when coalesce(review_summary.unresolved_pairs, 0) > 0 then 'llm'
        when coalesce(review_summary.steward_pairs, 0) > 0 then 'human'
        when coalesce(review_summary.review_pairs, 0) > 0 then 'llm'
        else 'rules'
    end as decided_by,
    coalesce(review_summary.review_pairs, 0) as review_pairs,
    duplicate_match.matched_id,
    duplicate_match.matched_name,
    current_timestamp as dbt_run_timestamp
from {{ ref('stg_purchased_company') }} as stg_purchased_company
left join duplicate_match
    on
        stg_purchased_company.record_key = duplicate_match.record_key
        and duplicate_match.rn = 1
left join review_summary
    on stg_purchased_company.record_key = review_summary.record_key
order by stg_purchased_company.record_key
