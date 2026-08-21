"""Scenario hooks for export_json.py.

summary(con, ctx)  -> dict merged into summary.json (the headline numbers)
history(con, ctx)  -> dict: one cell per pipeline step key in scenario.json
extra(ctx)         -> {"name.json": payload} for anything else the page wants
ctx has: action, loaded, queue, next_file, passed, failed, cfg

extra() opens its own read-only connection: export_json.py has closed its own
by then, and the scorecard needs to join warehouse rows to a file on disk.
"""

import csv
import json
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "scenario.duckdb"
GOLDEN = ROOT / "golden" / "review_pairs.json"
STATS_FILE = ROOT / "state" / "tiebreak_last.json"


def _stats() -> dict:
    if not STATS_FILE.exists():
        return {}
    try:
        return json.loads(STATS_FILE.read_text())
    except ValueError:
        return {}


def summary(con, ctx) -> dict:
    total, imported = con.execute(
        "select count(*), count(*) filter (where source <> 'crm_company') "
        "from main.dim_company").fetchone()
    status_counts = dict(con.execute(
        "select status, count(*) from main.dim_record_status group by status").fetchall())
    decider_counts = dict(con.execute(
        "select decided_by, count(*) from main.dim_record_status "
        "group by decided_by").fetchall())
    band_counts = dict(con.execute(
        "select pair_band, count(*) from main.trn_pair_band group by pair_band").fetchall())
    verdict_counts = dict(con.execute(
        "select verdict, count(*) from main.dim_llm_verdict group by verdict").fetchall())
    stats = _stats()
    return {
        "companies_total": total,
        "companies_imported": imported,
        "records_processed": sum(status_counts.values()),
        "duplicates_blocked": sum(v for k, v in status_counts.items()
                                  if k.startswith("duplicate")),
        "needs_review": status_counts.get("needs_review", 0),
        "status_counts": status_counts,
        "decided_by": decider_counts,
        "pair_bands": band_counts,
        "llm_verdicts": verdict_counts,
        "model": stats.get("model"),
        "prompt_version": stats.get("prompt_version"),
    }


def history(con, ctx) -> dict:
    """One row of the console's pipeline log, in the operator's words."""
    reset = ctx["action"] == "reset"
    last = None if reset else (ctx["loaded"][-1] if ctx["loaded"] else None)
    total = con.execute("select count(*) from main.dim_company").fetchone()[0]
    added = con.execute(
        "select count(*) from main.dim_record_status "
        "where status = 'new' and source_file = ?", [last]).fetchone()[0] if last else 0
    stats = _stats()

    rows = con.execute(
        "select count(*) from main.dim_record_status where source_file = ?",
        [last]).fetchone()[0] if last else 0
    bands = dict(con.execute(
        "select pair_band, count(*) from main.trn_pair_band group by pair_band").fetchall())
    by_rules = bands.get("auto_duplicate", 0) + bands.get("auto_new", 0)

    if reset:
        python = "reset · queue cleared"
    elif last:
        python = f"loaded {last}.csv · {rows} rows"
    else:
        python = "nothing left to load"

    dbt = (f"2 builds · {sum(bands.values())} pairs · {by_rules} by rules "
           f"· PASS={ctx['passed']}" if ctx["passed"] else "—")

    review = bands.get("review", 0)
    if reset or not review:
        llm = "no pairs in the review band"
    else:
        verdicts = stats.get("verdicts", {})
        said = ", ".join(f"{n} {v}" for v, n in sorted(verdicts.items()) if n) or "nothing"
        llm = (f"{review} to model · {stats.get('asked', 0)} asked now · {said} "
               f"· {stats.get('seconds', 0)} s")

    return {"python": python, "dbt": dbt, "llm": llm,
            "loaded_file": last, "added": added, "companies_total": total}


def _golden() -> dict[str, dict]:
    if not GOLDEN.exists():
        return {}
    return {row["pair_key"]: row
            for row in json.loads(GOLDEN.read_text()).get("labels", [])}


def extra(ctx) -> dict:
    """scorecard.json: the model against the truth, and the counterfactual.

    Positive class is 'duplicate': the expensive mistake is letting one in.
    needs_human is not scored as right or wrong, it is counted separately,
    because abstaining costs an import and admits nothing.
    """
    truth = _golden()
    con = duckdb.connect(str(DB), read_only=True)
    pairs = con.execute("""
        select pair_key, record_key, company_name, matched_name, band_reason,
               llm_verdict, llm_confidence, llm_reason, decided_by, pair_verdict
        from main.trn_pair_verdict where pair_band = 'review' order by pair_key
    """).fetchall()
    caught_by_rules = {r[0] for r in con.execute(
        "select distinct record_key from main.trn_pair_band "
        "where pair_band = 'auto_duplicate'").fetchall()}
    latency = con.execute(
        "select round(avg(latency_ms)) from main.dim_llm_verdict").fetchone()[0]
    scatter = [
        {"x": round(name_sim, 4), "y": round(addr_sim, 4), "band": band,
         "reason": reason, "name": company_name, "matched": matched_name}
        for name_sim, addr_sim, band, reason, company_name, matched_name
        in con.execute("""
            select name_sim, addr_sim, pair_band, band_reason,
                   company_name, matched_name
            from main.trn_pair_band order by pair_band, pair_key
        """).fetchall()
    ]
    cur = con.execute("""
        select * from main.dim_llm_verdict
        where verdict = 'duplicate' order by confidence desc, pair_key limit 1
    """)
    columns = [d[0] for d in cur.description]
    example = [dict(zip(columns, row)) for row in cur.fetchall()]
    con.close()

    tp = fp = fn = tn = abstained = unlabelled = 0
    rows = []
    admitted: dict[str, str] = {}
    for (key, record_key, name, matched, band, verdict, confidence,
         reason, decided_by, _pair_verdict) in pairs:
        label = truth.get(key)
        actual = label["truth"] if label else None
        if actual is None:
            unlabelled += 1
        elif verdict is None or verdict == "needs_human":
            abstained += 1
        elif verdict == "duplicate" and actual == "duplicate":
            tp += 1
        elif verdict == "duplicate":
            fp += 1
        elif actual == "duplicate":
            fn += 1
        else:
            tn += 1
        # Rules-only: every review pair is treated as new and the record is
        # imported. A truly duplicate pair on a record the rules did not
        # catch elsewhere is a duplicate company in master data.
        if actual == "duplicate" and record_key not in caught_by_rules:
            admitted[record_key] = name
        rows.append({"pair_key": key, "company_name": name, "matched_name": matched,
                     "band_reason": band, "truth": actual, "verdict": verdict,
                     "confidence": confidence, "reason": reason,
                     "decided_by": decided_by,
                     "why": label["why"] if label else None})

    answered = tp + fp + fn + tn
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / (tp + fn) if tp + fn else None
    f1 = (2 * precision * recall / (precision + recall)
          if precision and recall else None)
    stats = _stats()
    scorecard = {
        "model": stats.get("model"), "prompt_version": stats.get("prompt_version"),
        "review_pairs": len(pairs), "labelled": len(pairs) - unlabelled,
        "answered": answered, "abstained": abstained,
        "needs_human_rate": round(abstained / len(pairs), 3) if pairs else None,
        "true_positive": tp, "false_positive": fp,
        "false_negative": fn, "true_negative": tn,
        "precision": round(precision, 3) if precision is not None else None,
        "recall": round(recall, 3) if recall is not None else None,
        "f1": round(f1, 3) if f1 is not None else None,
        "avg_latency_ms": int(latency) if latency else None,
        "seconds_last_run": stats.get("seconds"),
        "asked_last_run": stats.get("asked"),
        "tok_per_s": stats.get("tok_per_s"),
        "counterfactual": {
            "records_admitted": len(admitted),
            "companies": sorted(set(admitted.values())),
        },
        "pairs": rows,
    }
    prompt = {"template": _prompt_template(),
              "version": stats.get("prompt_version"),
              "model": stats.get("model"),
              "example": example[0] if example else None}
    return {"scorecard.json": scorecard, "tiebreak.json": prompt,
            "bands.json": {"pairs": scatter,
                           "cutoffs": _cutoffs()}}


def _cutoffs() -> list[dict]:
    """The seed the banding reads, published so the slide quotes the file."""
    with open(ROOT / "seeds" / "match_band.csv", newline="") as fh:
        return list(csv.DictReader(fh))


def _prompt_template() -> str:
    """The prompt the last run used, read out of the script that sends it."""
    source = (ROOT / "scripts" / "tiebreak.py").read_text()
    start = source.find('PROMPT_TEMPLATE = """')
    if start < 0:
        return ""
    body = source[source.find("\n", start) + 1:]
    return body[:body.find('"""')].replace("{{", "{").replace("}}", "}")
