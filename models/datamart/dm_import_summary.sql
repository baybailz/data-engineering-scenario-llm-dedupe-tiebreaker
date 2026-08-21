-- What happened to the load, split by who decided it. One row per
-- status and decider, so "how much of this did the model touch" is a
-- filter rather than an argument.

select
    dim_record_status.status,
    dim_record_status.decided_by,
    count(*) as records,
    count(distinct dim_record_status.source_file) as source_files,
    sum(dim_record_status.review_pairs) as review_pairs,
    current_timestamp as dbt_run_timestamp
from {{ ref('dim_record_status') }} as dim_record_status
group by dim_record_status.status, dim_record_status.decided_by
order by dim_record_status.status, dim_record_status.decided_by
