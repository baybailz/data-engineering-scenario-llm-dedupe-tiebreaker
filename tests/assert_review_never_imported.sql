-- Guards: importing a record nobody decided.
--
-- needs_review means the model would not call it and no steward has. Those
-- records are held, not imported: they must not reach the company dimension
-- through any path, including the id sequence in dim_purchased_company.
--
-- Any row returned fails the build.

select dim_company.company_id as offender
from {{ ref('dim_company') }} as dim_company
inner join {{ ref('dim_record_status') }} as dim_record_status
    on dim_company.source_record_key = dim_record_status.record_key
where dim_record_status.status = 'needs_review'
