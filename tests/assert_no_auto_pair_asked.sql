-- Guards: the model reaching past its band.
--
-- The whole claim of this pipeline is that rules decide the clear cases and
-- the model only sees the murky middle. That claim is one join away from
-- being false: widen a band by accident and the model starts answering pairs
-- the rules had already settled, quietly and at cost.
--
-- Every pair that has a recorded model call must be in the review band.
-- Any row returned fails the build.

select
    trn_pair_band.pair_key as offender,
    trn_pair_band.pair_band
from {{ ref('trn_pair_band') }} as trn_pair_band
inner join {{ ref('llm_verdict') }} as llm_verdict
    on trn_pair_band.pair_key = llm_verdict.pair_key
where trn_pair_band.pair_band <> 'review'
