# Rules decide the clear cases. A small model breaks the ties.

A deterministic matcher already imports purchased company lists into a CRM without
creating duplicates. It is confident about most candidate pairs and wrong to be
confident about the rest. This pipeline puts those pairs in a named band, sends only
that band to a 3B model running free on the CI runner, and stores every verdict with
the sentence behind it.

**[Live demo →](https://baybailz.github.io/data-engineering-scenario-llm-dedupe-tiebreaker/)** — a
presentation and a working console. The Load button dispatches a GitHub Actions workflow
that runs the real pipeline, calls the real model, and publishes the result back to the page.

**Try two records.** The `try it` tab runs the matcher in the page. `docs/tryit.js` ports the
normalising macros, the scoring and the banding, and agrees with DuckDB's
`jaro_winkler_similarity` to the last decimal on every pair the pipeline has scored. Type over
a field and the band moves. A pair that lands in `review` can be dispatched to `qwen2.5:3b` on
the runner, or answered by `Qwen2.5-0.5B` in your own browser on the same prompt. Nothing
outside the review band is ever asked, there as here.

## The hard part

The rules ask for name **and** address, with a matching street number. That is the right
rule and it misses a whole shape of duplicate:

| Purchased row | Compared against | Rules say | Truth |
|---|---|---|---|
| `Chick-fil-A · PO Box 725489` | `Chick-fil-A · 5200 Buffington Rd` | new | **duplicate** — same phone, same domain, no street number to match |
| `Riverwood Dental Partners · 3350 Riverwood Pkwy Ste 1900` | `Peachtree Dental Group · same suite` | new | **duplicate** — one practice, second trading name |
| `Rockdale Paper Supply · Sigman Road at Highway 138` | `Rockdale Paper Supply · 1100 Sigman Road` | new | **duplicate** — the address lost its number |
| `Home Depot · 3535 Peachtree Rd NE` | `Home Depot · 2455 Paces Ferry Rd SE` | new | new — same brand, second store |

Loosen the rule to catch the first three and you import the fourth as a duplicate.
The scores cannot tell them apart. A sentence of judgement can.

## How it works

1. **Band every pair.** `trn_pair_band` sorts candidate pairs into `auto_duplicate`,
   `auto_new` and `review`. The cutoffs are rows in `seeds/match_band.csv`, so a steward
   moves a number rather than opening a pull request. On the full demo load, 472 of 489
   pairs never leave the rules.
2. **Ask about the band only.** `scripts/tiebreak.py` sends one pair per call to Ollama
   with `format: "json"` and temperature 0, and parses strictly: an unusable answer is
   retried once, then parked as `needs_human`. Answers are cached by pair key and prompt
   hash, so a re-run asks nothing.
3. **Build downstream on the answers.** The verdicts are written to `seeds/llm_verdict.csv`
   and a second `dbt build` lands them. `dim_record_status` gains `decided_by`
   (`rules` · `llm` · `human`); `needs_review` records go to `dim_review_queue` and never
   reach `dim_company`.
4. **Score it against a golden set.** `golden/review_pairs.json` carries a hand-written true
   label for every review pair. `scripts/scenario.py` publishes precision, recall, F1, the
   abstention rate, and the counterfactual: what rules alone would have imported.

The model never overrides a rule. A singular test fails the build if a pair outside the
review band has a model call against it.

## What it scored

Full load, `qwen2.5:3b`, 17 review pairs against the golden set: precision 1.00,
recall 1.00, F1 1.00, and `needs_human` on 18% of the band. Rules alone would have
admitted **3 duplicate companies** into master data.

Seventeen labelled pairs is a golden set, not a benchmark; a perfect score means the band
is narrow, not that the model is clever.

Observed on `ubuntu-latest`, one file per run, CPU only. `qwen2.5:3b` generates at
**8.4 tok/s** there, and one question costs about **12 s** of wall clock. Two runs so far:
**118 s** and **163 s** end to end, the difference being the Ollama install and cache
restore (31 s cold, 66 s warm) rather than the model. dbt is 13–15 s across both builds.

Every one of those numbers is published by the run itself into
`state/tiebreak_last.json` and `docs/data/scorecard.json`; the page reads them, and so
does this paragraph.

## Layout

```
incoming/          company CSVs waiting to be loaded
golden/            the true label for every review pair, hand written
scripts/           run.py (ingest) · tiebreak.py (the model) · export_json.py · scenario.py
seeds/             master data · aliases · match_band cutoffs · llm_verdict · steward_verdict
models/stage/      normalize both sides into match keys
models/transform/  block, score, band, then resolve one verdict per pair
models/conformed/  dim_company · dim_record_status · dim_company_duplicates
                   dim_llm_verdict (the audit) · dim_review_queue (the work list)
models/datamart/   dm_import_summary · dm_tiebreak_scorecard · dm_naive_import
tests/             no auto-band pair was asked · no held record was imported
docs/              the presentation and console, published by Pages
                   tryit.js is the matcher, ported to the browser
```

## Run it

Locally, free, about three minutes with Ollama already serving:

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
ollama pull qwen2.5:3b
export DBT_PROFILES_DIR=.
.venv/bin/python scripts/run.py                          # stage the next file
.venv/bin/dbt build --select +trn_pair_band              # the review band
.venv/bin/python scripts/tiebreak.py                     # ask the model
.venv/bin/dbt build --select tag:scenario                # everything downstream
```

Repeat to load the remaining files one at a time; `--action reset` starts over.
Those are the same commands the GitHub Actions workflow runs, with
`.github/actions/ollama` starting the server first. `OLLAMA_URL` and `OLLAMA_MODEL`
point it somewhere else.

Every pull request runs `dbt build --full-refresh` plus `sqlfluff` against the committed
`seeds/llm_verdict.csv` and calls no model at all, so CI is deterministic and costs nothing.

## What I would add next

- Batch the band into one call per record instead of one per pair; most of the latency is
  the same question asked about four near-identical targets.
- A confidence floor per band, tuned on a larger golden set, below which the answer is
  parked instead of used.
- A steward UI over `dim_review_queue` that writes `seeds/steward_verdict.csv`, so closing
  a queue item is not a text editor.
- Sample the auto bands into the golden set as well, so the claim "the rules are right about
  the clear cases" is also a number.
