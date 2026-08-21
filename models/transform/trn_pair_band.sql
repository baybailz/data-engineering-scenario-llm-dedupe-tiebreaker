-- Which pairs the rules can decide, and which ones they cannot.
--   auto_duplicate  the existing classifier already called it: name and address
--                   agree, or a hard identifier backs the name. Untouched.
--   auto_new        nothing close enough to be worth a second look.
--   review          the murky middle. Three shapes, all of them read from
--                   seeds/match_band.csv so a steward can move a cutoff
--                   without a pull request.
-- The rules keep their verdict. This model only decides who gets asked.

with scored_pairs as (
    select * from {{ ref('trn_scored_pairs') }}
),

band_weak_address as (
    select * from {{ ref('match_band') }}
    where band = 'review_weak_address'
),

band_hard_key_only as (
    select * from {{ ref('match_band') }}
    where band = 'review_hard_key_only'
),

band_weak_name as (
    select * from {{ ref('match_band') }}
    where band = 'review_weak_name'
),

banded as (
    select
        scored_pairs.record_key || '~' || scored_pairs.matched_id as pair_key,
        scored_pairs.*,
        (
            coalesce(scored_pairs.phone_match, false)
            or coalesce(scored_pairs.domain_match, false)
        ) as hard_key_match,
        band_weak_address.name_sim_min as weak_address_name_min,
        band_weak_address.addr_sim_min as weak_address_addr_min,
        band_hard_key_only.name_sim_min as hard_key_name_min,
        band_weak_name.name_sim_min as weak_name_name_min,
        band_weak_name.name_sim_max as weak_name_name_max,
        band_weak_name.addr_sim_min as weak_name_addr_min
    from scored_pairs
    cross join band_weak_address
    cross join band_hard_key_only
    cross join band_weak_name
)

select
    pair_key,
    record_key,
    source_file,
    company_name,
    address_1,
    city,
    state,
    zip,
    matched_side,
    matched_id,
    matched_name,
    matched_address,
    name_sim,
    addr_sim,
    zip_match,
    city_match,
    street_match,
    phone_match,
    domain_match,
    hard_key_match,
    match_class,
    case
        when match_class = 'duplicate' then 'auto_duplicate'
        when
            name_sim >= weak_address_name_min
            and addr_sim >= weak_address_addr_min
            then 'review'
        when hard_key_match and name_sim >= hard_key_name_min then 'review'
        when
            name_sim >= weak_name_name_min
            and name_sim < weak_name_name_max
            and addr_sim >= weak_name_addr_min
            then 'review'
        else 'auto_new'
    end as pair_band,
    case
        when match_class = 'duplicate' then 'the rules already agree'
        when
            name_sim >= weak_address_name_min
            and addr_sim >= weak_address_addr_min
            then 'review_weak_address'
        when hard_key_match and name_sim >= hard_key_name_min
            then 'review_hard_key_only'
        when
            name_sim >= weak_name_name_min
            and name_sim < weak_name_name_max
            and addr_sim >= weak_name_addr_min
            then 'review_weak_name'
        else 'nothing close enough'
    end as band_reason
from banded
