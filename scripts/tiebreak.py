#!/usr/bin/env python3
"""Ask a small local model about the pairs the rules could not decide.

Runs between the two dbt builds:

    run.py -> dbt build --select +trn_pair_band -> tiebreak.py
           -> dbt build --select tag:scenario   -> export_json.py

The first build produces the review band. This reads it, asks the model one
question per pair, and writes seeds/llm_verdict.csv. The second build lands
that seed and rebuilds the conformed layer on top of it.

Rules of the road:
  * only pairs whose band is 'review' are ever sent. The auto bands keep
    their verdict and a singular test fails the build if one leaks through.
  * the answer must be JSON with a verdict we recognise. One retry, then the
    pair is parked as needs_human. A shrug is a valid answer.
  * every call is persisted with its reason, model, prompt version and
    latency, so any verdict on the page can be traced back to the call.
  * answers are cached by pair_key + prompt_version. Re-running a load does
    not re-ask, so a run stays inside the free-runner budget.
  * --pair answers one pair typed on the page and writes only
    docs/data/try_verdict.json. Same prompt, same model, same parser, and it
    touches neither the seed nor the demo's queue state.

env: OLLAMA_URL (default http://localhost:11434), OLLAMA_MODEL (qwen2.5:3b)
"""

import argparse
import csv
import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "scenario.duckdb"
SEED_FILE = ROOT / "seeds" / "llm_verdict.csv"
STATS_FILE = ROOT / "state" / "tiebreak_last.json"
TRY_FILE = ROOT / "docs" / "data" / "try_verdict.json"
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5:3b")
VERDICTS = ("duplicate", "new", "needs_human")
COLS = ["pair_key", "verdict", "confidence", "reason", "model",
        "prompt_version", "latency_ms", "decided_at"]

PROMPT_TEMPLATE = """\
You are resolving company records for a CRM. Two records are below.
Decide whether they are the SAME company at the SAME location.

Rules you must apply:
- A different street number on the same street is a DIFFERENT location: new.
- A different city or a different zip with a different street is: new.
- A PO box, a suite, or a cross street with no number is a way of writing the
  SAME address when the phone number or the website already agree: duplicate.
- The same phone number AND the same website is strong evidence of the same
  company, but it does not settle a second branch of a chain.
- If the records genuinely do not settle it, answer needs_human.

Record A
  name:    {a_name}
  address: {a_address}
  city:    {a_city}
  state:   {a_state}
  zip:     {a_zip}
  phone:   {a_phone}
  domain:  {a_domain}

Record B
  name:    {b_name}
  address: {b_address}
  city:    {b_city}
  state:   {b_state}
  zip:     {b_zip}
  phone:   {b_phone}
  domain:  {b_domain}

Answer with JSON only, exactly this shape:
{{"verdict": "duplicate" | "new" | "needs_human", "confidence": 0.0-1.0, "reason": "<one sentence>"}}
"""
PROMPT_VERSION = hashlib.sha256(PROMPT_TEMPLATE.encode()).hexdigest()[:12]


def dash(value) -> str:
    text = "" if value is None else str(value).strip()
    return text or "—"


def build_prompt(pair: dict) -> str:
    return PROMPT_TEMPLATE.format(
        a_name=dash(pair["company_name"]), a_address=dash(pair["address_1"]),
        a_city=dash(pair["city"]), a_state=dash(pair["state"]),
        a_zip=dash(pair["zip"]), a_phone=dash(pair["phone_a"]),
        a_domain=dash(pair["domain_a"]),
        b_name=dash(pair["matched_name"]), b_address=dash(pair["matched_address"]),
        b_city=dash(pair["matched_city"]), b_state=dash(pair["matched_state"]),
        b_zip=dash(pair["matched_zip"]), b_phone=dash(pair["phone_b"]),
        b_domain=dash(pair["domain_b"]),
    )


def call_model(prompt: str, timeout: int) -> tuple[str, int, float]:
    """One /api/generate call.

    Returns the raw response text, the wall latency, and the generation rate
    the server reports. The rate is the honest number for "how fast is this
    model here": the wall latency also carries the weight load.
    """
    body = json.dumps({
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "format": "json",
        "stream": False,
        "options": {"temperature": 0, "seed": 7, "num_predict": 160,
                    "num_ctx": 2048},
        # keep the weights resident between pairs: without this the runner
        # reloads 2 GB for every question and the load takes minutes.
        "keep_alive": "5m",
    }).encode()
    request = urllib.request.Request(
        f"{OLLAMA_URL}/api/generate", data=body,
        headers={"Content-Type": "application/json"})
    started = time.perf_counter()
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read())
    latency_ms = int((time.perf_counter() - started) * 1000)
    nanos = payload.get("eval_duration") or 0
    tok_per_s = round(payload.get("eval_count", 0) / (nanos / 1e9), 1) if nanos else 0.0
    return payload.get("response", ""), latency_ms, tok_per_s


def parse(raw: str) -> dict | None:
    """Strict: JSON object, a verdict we know, a confidence we can use."""
    try:
        answer = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(answer, dict) or answer.get("verdict") not in VERDICTS:
        return None
    try:
        confidence = round(min(1.0, max(0.0, float(answer.get("confidence", 0)))), 2)
    except (TypeError, ValueError):
        return None
    reason = str(answer.get("reason", "")).strip().replace("\n", " ")
    return {"verdict": answer["verdict"], "confidence": confidence,
            "reason": reason[:240] or "no reason given"}


def ask(pair: dict, timeout: int) -> dict:
    """Ask once, retry once, then park it. Latency covers every attempt."""
    prompt = build_prompt(pair)
    spent, rate = 0, 0.0
    for attempt in (1, 2):
        try:
            raw, latency, rate = call_model(prompt, timeout)
        except (urllib.error.URLError, TimeoutError, ValueError) as err:
            raw, latency = "", timeout * 1000
            print(f"  ! {pair['pair_key']} attempt {attempt}: {err}")
        spent += latency
        answer = parse(raw)
        if answer:
            return {**answer, "latency_ms": spent, "tok_per_s": rate}
        print(f"  ! {pair['pair_key']} attempt {attempt}: unusable answer")
    return {"verdict": "needs_human", "confidence": 0.0,
            "reason": "the model did not return a usable verdict twice running",
            "latency_ms": spent, "tok_per_s": rate}


def read_seed() -> dict[str, dict]:
    if not SEED_FILE.exists():
        return {}
    with open(SEED_FILE, newline="") as fh:
        return {row["pair_key"]: row for row in csv.DictReader(fh)}


def write_seed(rows: list[dict]) -> None:
    SEED_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(SEED_FILE, "w", newline="") as fh:
        writer = csv.DictWriter(fh, COLS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(rows, key=lambda r: r["pair_key"]))


def review_pairs() -> list[dict]:
    """The murky band, with both sides of the pair spelled out for the prompt."""
    con = duckdb.connect(str(DB), read_only=True)
    cur = con.execute("""
        select
            band.*,
            purchased.primary_phone_number as phone_a,
            purchased.web_domain as domain_a,
            coalesce(crm.city, other.city) as matched_city,
            coalesce(crm.state, other.state) as matched_state,
            coalesce(crm.zip, other.zip) as matched_zip,
            coalesce(crm.phone_number, other.primary_phone_number) as phone_b,
            coalesce(crm.web_domain, other.web_domain) as domain_b
        from main.trn_pair_band as band
        inner join main.stg_purchased_company as purchased
            on band.record_key = purchased.record_key
        left join main.stg_company as crm
            on band.matched_side = 'crm'
            and band.matched_id = cast(crm.company_id as varchar)
        left join main.stg_purchased_company as other
            on band.matched_side <> 'crm' and band.matched_id = other.record_key
        where band.pair_band = 'review'
        order by band.pair_key
    """)
    cols = [d[0] for d in cur.description]
    pairs = [dict(zip(cols, row)) for row in cur.fetchall()]
    con.close()
    return pairs


def url_domain(value) -> str:
    """macros/normalize.sql url_domain, so a typed website reads like a seeded one."""
    text = re.sub(r"^https?://", "", str(value or "").strip().lower())
    text = re.sub(r"^www[.]", "", text)
    return re.sub(r"[/?#].*$", "", text)


def pair_of(record_a: dict, record_b: dict) -> dict:
    """Two loose records in the page's shape, in the shape build_prompt wants."""
    return {
        "pair_key": "try", "company_name": record_a.get("name"),
        "address_1": record_a.get("address"), "city": record_a.get("city"),
        "state": record_a.get("state"), "zip": record_a.get("zip"),
        "phone_a": record_a.get("phone"), "domain_a": url_domain(record_a.get("website")),
        "matched_name": record_b.get("name"), "matched_address": record_b.get("address"),
        "matched_city": record_b.get("city"), "matched_state": record_b.get("state"),
        "matched_zip": record_b.get("zip"), "phone_b": record_b.get("phone"),
        "domain_b": url_domain(record_b.get("website")),
    }


def try_pair(raw_a: str, raw_b: str, timeout: int) -> None:
    """Answer one pair typed on the page and publish it. Nothing else moves.

    Same prompt, same model, same parser as the pipeline. It writes only
    docs/data/try_verdict.json: no seed, no warehouse, no queue state, so a
    visitor's question cannot change what the demo shows.
    """
    record_a, record_b = json.loads(raw_a), json.loads(raw_b)
    pair = pair_of(record_a, record_b)
    print(f"[tiebreak] one pair · model {OLLAMA_MODEL} · prompt {PROMPT_VERSION}")
    answer = ask(pair, timeout)
    verdict = {
        "verdict": answer["verdict"], "confidence": answer["confidence"],
        "reason": answer["reason"], "model": OLLAMA_MODEL,
        "prompt_version": PROMPT_VERSION, "latency_ms": answer["latency_ms"],
        "tok_per_s": answer["tok_per_s"], "record_a": record_a, "record_b": record_b,
        "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    TRY_FILE.parent.mkdir(parents=True, exist_ok=True)
    TRY_FILE.write_text(json.dumps(verdict, indent=1) + "\n")
    print(f"  {answer['verdict']} ({answer['confidence']}) "
          f"{answer['latency_ms']}ms · {answer['reason']}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--timeout", type=int, default=90)
    ap.add_argument("--action", default="load_next")
    ap.add_argument("--pair", nargs=2, metavar=("RECORD_A", "RECORD_B"),
                    help="two JSON records: answer just this pair and publish it")
    args = ap.parse_args()

    if args.pair:
        try_pair(args.pair[0], args.pair[1], args.timeout)
        return

    if args.action == "reset":
        write_seed([])
        STATS_FILE.write_text(json.dumps(
            {"asked": 0, "cached": 0, "review_pairs": 0, "seconds": 0.0,
             "tok_per_s": None, "verdicts": {}, "model": OLLAMA_MODEL,
             "prompt_version": PROMPT_VERSION}, indent=1) + "\n")
        print("[tiebreak] reset · verdict seed emptied")
        return

    pairs = review_pairs()
    cached = read_seed()
    kept, asked, started = [], 0, time.perf_counter()
    rates: list[float] = []
    print(f"[tiebreak] {len(pairs)} review pairs · model {OLLAMA_MODEL} "
          f"· prompt {PROMPT_VERSION}")

    for pair in pairs:
        previous = cached.get(pair["pair_key"])
        if previous and previous.get("prompt_version") == PROMPT_VERSION:
            kept.append({c: previous.get(c, "") for c in COLS})
            continue
        answer = ask(pair, args.timeout)
        asked += 1
        rates.append(answer["tok_per_s"])
        print(f"  {pair['pair_key']}: {answer['verdict']} "
              f"({answer['confidence']}) {answer['latency_ms']}ms "
              f"{answer['tok_per_s']} tok/s")
        kept.append({
            "pair_key": pair["pair_key"], "verdict": answer["verdict"],
            "confidence": answer["confidence"], "reason": answer["reason"],
            "model": OLLAMA_MODEL, "prompt_version": PROMPT_VERSION,
            "latency_ms": answer["latency_ms"],
            "decided_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        })

    write_seed(kept)
    counts: dict[str, int] = {}
    for row in kept:
        counts[row["verdict"]] = counts.get(row["verdict"], 0) + 1
    live = [r for r in rates if r]
    stats = {"asked": asked, "cached": len(kept) - asked,
             "review_pairs": len(pairs),
             "seconds": round(time.perf_counter() - started, 1),
             "tok_per_s": round(sum(live) / len(live), 1) if live else None,
             "verdicts": counts, "model": OLLAMA_MODEL,
             "prompt_version": PROMPT_VERSION}
    STATS_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATS_FILE.write_text(json.dumps(stats, indent=1) + "\n")
    print(f"[tiebreak] asked {asked}, reused {stats['cached']}, "
          f"{stats['seconds']}s · {counts}")


if __name__ == "__main__":
    main()
