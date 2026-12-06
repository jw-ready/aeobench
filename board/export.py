#!/usr/bin/env python3
"""Build the aeobench board (site/) from Elmo's database.

Scores every tracked company over the last WINDOW_DAYS of answers and writes
site/data.json plus the downloads; board/build.mjs then renders index.html from
data.json with the same code the page runs in the browser.
"""
import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
import pathlib
import shutil
import statistics
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
BOARD = ROOT / "board"
SITE = ROOT / "site"
BRAND = "aeobench"
VERSION = "v1"
WINDOW_DAYS = 28
ROUND_HOURS = 56
# Position and tone are averages over a company's mentions; below this many the
# average is too noisy to rank, so those companies are shown but not starred.
MIN_MENTIONS = 20
ENGINES = [
    ("chatgpt", "ChatGPT"),
    ("google-ai-mode", "Google AI Mode"),
    ("google-ai-overview", "AI Overviews"),
    ("gemini", "Gemini"),
    ("bing-ai-mode", "Bing Copilot"),
    ("claude", "Claude"),
]
KINDS = {
    "software": {"label": "AEO tool", "plural": "AEO tools", "meaning": "A product built for AEO"},
    "suite": {"label": "Platform add-on", "plural": "Platform add-ons",
              "meaning": "An AEO feature inside a bigger SEO or marketing platform"},
    "agency": {"label": "Agency", "plural": "Agencies", "meaning": "A team you hire to do the work"},
}
QUESTION_SETS = [("all", "All questions"), ("software", "Software"), ("agency", "Agency"), ("either", "Open")]
METRICS = (
    [{"key": "all", "label": "All engines", "dir": "up", "kind": "pct"}]
    + [{"key": k, "label": l, "dir": "up", "kind": "pct", "engine": True} for k, l in ENGINES]
    + [
        {"key": "cited", "label": "Site cited", "dir": "up", "kind": "pct"},
        {"key": "position", "label": "Avg. position", "dir": "down", "kind": "num", "min_mentions": MIN_MENTIONS},
        {"key": "positive", "label": "Positive tone", "dir": "up", "kind": "pct", "min_mentions": MIN_MENTIONS},
    ]
)
PALETTE = [
    "#4269d0", "#efb118", "#ff725c", "#6cc5b0", "#3ca951", "#ff8ab7", "#a463f2", "#97bbf5", "#9c6b4e", "#9498a0",
    "#1c32ff", "#e8590c", "#087f5b", "#8f2d56", "#2f4b7c", "#66a80f", "#5f3dc4", "#00a3a3", "#8c8c1a", "#492f5c",
    "#2e9fd8", "#d6336c", "#343a40", "#f08c00",
]


def sql(query):
    out = subprocess.run(
        ["docker", "compose", "-f", str(ROOT / "deploy" / "compose.yaml"), "exec", "-T", "postgres",
         "psql", "-U", "postgres", "-d", "elmo", "-At", "-v", "ON_ERROR_STOP=1", "-c", query],
        check=True, capture_output=True, text=True,
    ).stdout
    return [json.loads(line) for line in out.splitlines() if line.strip()]


def load():
    runs = sql(f"""
        select json_build_object(
          'id', r.id, 'prompt', r.prompt_id, 'engine', r.model, 'version', r.version, 'at', r.created_at,
          'text', e.text_content, 'judged', m.run_id is not null,
          'assess', coalesce(m.assessments->'competitors', '{{}}'::jsonb),
          'mentioned', coalesce(m.competitors_mentioned, '{{}}'),
          'cites', coalesce((select json_agg(json_build_object('url', c.url, 'domain', c.domain) order by c.citation_index)
                             from citations c where c.prompt_run_id = r.id), '[]'))
        from prompt_runs r
        left join run_extractions e on e.run_id = r.id
        left join run_mentions m on m.run_id = r.id
        where r.brand_id = '{BRAND}' and r.created_at > now() - interval '{WINDOW_DAYS} days'
        order by r.created_at""")
    prompts = sql(f"""select json_build_object('id', id, 'value', value, 'tags', tags)
                      from prompts where brand_id = '{BRAND}' and enabled order by created_at""")
    tracked = sql(f"""select json_build_object('name', name, 'domains', domains)
                      from competitors where brand_id = '{BRAND}' order by name""")
    return runs, prompts, tracked


def domain_of(value):
    value = value.lower().strip()
    if "//" in value:
        value = value.split("//", 1)[1]
    return value.split("/", 1)[0].removeprefix("www.")


def cites_company(run, domains):
    for cite in run["cites"]:
        d = domain_of(cite["domain"] or cite["url"])
        if any(d == cd or d.endswith("." + cd) for cd in domains):
            return True
    return False


def wilson(k, n, z=1.96):
    """95% interval for a share of k in n answers."""
    if not n:
        return None, None
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


def averaged(per_engine):
    """Mean of per-engine shares, each engine counted equally, with a 95% interval."""
    parts = [(k / n, n) for k, n in per_engine if n]
    if not parts:
        return None, None, None
    p = statistics.fmean(s for s, _ in parts)
    se = math.sqrt(sum(s * (1 - s) / n for s, n in parts)) / len(parts)
    return p, max(0.0, p - 1.96 * se), min(1.0, p + 1.96 * se)


def score(companies, runs):
    by_engine = {key: [r for r in runs if r["engine"] == key] for key, _ in ENGINES}
    rounds = sorted({r["round"] for r in runs})
    out = {}
    for company in companies:
        name, domains = company["name"], [domain_of(d) for d in company["domains"]]
        row = {}
        named_counts, cited_counts = [], []
        engines_named = 0
        for key, answers in by_engine.items():
            k = sum(name in r["mentioned"] for r in answers)
            n = len(answers)
            lo, hi = wilson(k, n)
            row[key] = k / n if n else None
            row[key + "_lo"], row[key + "_hi"] = lo, hi
            named_counts.append((k, n))
            cited_counts.append((sum(cites_company(r, domains) for r in answers), n))
            engines_named += k > 0
        row["all"], row["all_lo"], row["all_hi"] = averaged(named_counts)
        row["cited"], row["cited_lo"], row["cited_hi"] = averaged(cited_counts)
        row["rounds"] = None
        if len(rounds) > 1:
            per_round = []
            for rnd in rounds:
                p, _, _ = averaged([(sum(name in r["mentioned"] for r in a if r["round"] == rnd),
                                     sum(1 for r in a if r["round"] == rnd)) for a in by_engine.values()])
                if p is not None:
                    per_round.append(round(p, 4))
            row["rounds"] = per_round
        named = [r for r in runs if name in r["mentioned"]]
        assessments = [r["assess"].get(name, {}) for r in named]
        positions = [a["position"] for a in assessments if isinstance(a.get("position"), (int, float))]
        sentiments = [a.get("sentiment") for a in assessments if a.get("sentiment")]
        row["position"] = statistics.fmean(positions) if positions else None
        row["positive"] = sentiments.count("positive") / len(sentiments) if sentiments else None
        row["negative"] = sentiments.count("negative")
        row["mentions"] = len(named)
        row["engines_named"] = engines_named
        out[name] = {k: (round(v, 4) if isinstance(v, float) else v) for k, v in row.items()}
    return out


def color_for(name):
    return PALETTE[int(hashlib.sha256(name.encode()).hexdigest(), 16) % len(PALETTE)]


def ranked(results, companies, key, kind=None, min_mentions=0, reverse=True):
    rows = [(c["name"], results[c["name"]]) for c in companies
            if (kind is None or c["kind"] == kind) and results[c["name"]][key] is not None
            and results[c["name"]]["mentions"] >= max(1, min_mentions)]
    return sorted(rows, key=lambda nr: nr[1][key], reverse=reverse)


def pct(v):
    return f"{round(v * 100)}%"


def shares(rows, key):
    return [f"{name} ({pct(row[key])})" for name, row in rows]


def listing(names):
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def headline_and_faq(results, companies, prompts, n_answers, rounds, updated):
    allq, agency_q = results["all"], results["agency"]
    top = ranked(allq, companies, "all")
    tools = ranked(allq, companies, "all", "software")
    addons = ranked(allq, companies, "all", "suite")
    agencies = ranked(agency_q, companies, "all", "agency")
    cited = ranked(allq, companies, "cited")
    stats = []
    if top:
        stats.append({"label": "Most recommended", "value": pct(top[0][1]["all"]), "winner": top[0][0],
                      "note": f"{top[1][0]} is {pct(top[1][1]['all'])}" if len(top) > 1 else ""})
    if agencies:
        stats.append({"label": "Top agency", "value": pct(agencies[0][1]["all"]), "winner": agencies[0][0],
                      "note": f"{agencies[1][0]} is {pct(agencies[1][1]['all'])}" if len(agencies) > 1 else ""})
    if addons:
        stats.append({"label": "Top platform add-on", "value": pct(addons[0][1]["all"]), "winner": addons[0][0],
                      "note": f"{addons[1][0]} is {pct(addons[1][1]['all'])}" if len(addons) > 1 else ""})
    if cited:
        stats.append({"label": "Most cited site", "value": pct(cited[0][1]["cited"]), "winner": cited[0][0],
                      "note": f"{cited[1][0]} is {pct(cited[1][1]['cited'])}" if len(cited) > 1 else ""})

    faq = []
    if len(top) >= 3:
        faq.append({"q": "Which AEO company do AI engines recommend most?",
                    "a": f"{top[0][0]}, named in {pct(top[0][1]['all'])} of answers across six engines, ahead of "
                         f"{top[1][0]} ({pct(top[1][1]['all'])}) and {top[2][0]} ({pct(top[2][1]['all'])})."})
    if len(tools) >= 5:
        faq.append({"q": "What is the best AEO tool, according to AI engines?",
                    "a": f"{tools[0][0]} ({pct(tools[0][1]['all'])} of answers), then {listing(shares(tools[1:5], 'all'))}."})
    if len(agencies) >= 5:
        faq.append({"q": "What is the best AEO agency, according to AI engines?",
                    "a": f"On agency questions: {agencies[0][0]} ({pct(agencies[0][1]['all'])} of answers), "
                         f"then {listing(shares(agencies[1:5], 'all'))}."})
    if len(addons) >= 4:
        faq.append({"q": "Which SEO platforms do engines recommend for AEO?",
                    "a": f"{addons[0][0]} ({pct(addons[0][1]['all'])}), then {listing(shares(addons[1:4], 'all'))}."})
    per_engine = []
    for key, label in ENGINES:
        r = ranked(allq, companies, key)
        if r:
            best = r[0][1][key]
            names = [n for n, row in r if row[key] == best]
            per_engine.append(f"{label}: {listing(names)} ({pct(best)})")
    if per_engine:
        faq.append({"q": "Which AEO company does each AI engine recommend most?", "a": ". ".join(per_engine) + "."})
    gaps = []
    for name, row in top[:20]:
        vals = [(row[k], l) for k, l in ENGINES if row[k] is not None]
        hi, lo = max(vals), min(vals)
        gaps.append((hi[0] - lo[0], name, hi, lo))
    if gaps:
        g = max(gaps)
        faq.append({"q": "Do the AI engines agree?",
                    "a": f"Not always. The widest gap in the top 20 is {g[1]}: {pct(g[2][0])} on {g[2][1]}, "
                         f"{pct(g[3][0])} on {g[3][1]}."})
    if len(cited) >= 4:
        faq.append({"q": "Which AEO companies' own sites do AI engines cite most?",
                    "a": f"{listing(shares(cited[:4], 'cited'))} of answers link to their sites."})
    counts = {k: sum(c["kind"] == k for c in companies) for k in KINDS}
    faq.append({"q": "Which companies are compared?",
                "a": f"{len(companies)} companies that sell answer engine optimization: {counts['software']} AEO tools, "
                     f"{counts['suite']} platform add-ons and {counts['agency']} agencies. Anyone can add one with a pull request "
                     "on GitHub (github.com/jw-ready/aeobench)."})
    faq.append({"q": "How are the answers collected and scored?",
                "a": f"{len(prompts)} buyer questions that name no company go to ChatGPT, Gemini, Google AI Mode, Google AI "
                     "Overviews and Bing Copilot as a signed-out US visitor, and to Claude Sonnet 5.5 with web search. "
                     "Jev 1.13 from TypeSafe judges whether each answer names each company, its position and the tone."})
    faq.append({"q": "Why is Perplexity missing?",
                "a": "Only Perplexity's API is available, and it is not the answer Perplexity's users see."})
    faq.append({"q": "How often are the results updated?",
                "a": f"Every {ROUND_HOURS} hours, about three times a week. The board covers the last {WINDOW_DAYS} days."})
    return stats, faq


def report_md(data, companies):
    lines = [f"# aeobench {data['version']}: AEO company benchmarks", "",
             f"Updated {data['updated_text']}. {data['answers']:,} answers from {data['rounds']} "
             f"{'round' if data['rounds'] == 1 else 'rounds'}, {len(companies)} companies, six engines.", "",
             "Share of answers that name each company (all questions).", "",
             "| # | Company | Type | All engines | " + " | ".join(l for _, l in ENGINES) + " | Site cited |",
             "|---|---|---|---|" + "---|" * len(ENGINES) + "---|"]
    kinds = {c["name"]: c["kind"] for c in companies}
    res = data["results"]["all"]
    order = sorted((n for n in res if res[n]["mentions"]), key=lambda n: -res[n]["all"])
    for i, n in enumerate(order, 1):
        r = res[n]
        cells = [pct(r[k]) if r[k] is not None else "–" for k, _ in ENGINES]
        lines.append(f"| {i} | {n} | {KINDS[kinds[n]]['label']} | {pct(r['all'])} | " + " | ".join(cells) + f" | {pct(r['cited'])} |")
    lines += ["", "## Questions and answers", ""]
    for item in data["faq"]:
        lines += [f"### {item['q']}", "", item["a"], ""]
    lines += ["## The questions asked", ""] + [f"- {q['question']}" for q in data["questions"]] + [""]
    return "\n".join(lines)


def write_atomic(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def main():
    runs, prompts, tracked = load()
    listed = {c["name"]: c for c in json.load(open(BOARD / "companies.json"))}
    companies = []
    for c in tracked:
        info = listed.get(c["name"], {})
        companies.append({"name": c["name"], "kind": info.get("kind", "software"),
                          "domains": c["domains"] or info.get("domains", []), "says": info.get("says", ""),
                          "color": color_for(c["name"])})
    prompt_by_id = {p["id"]: p for p in prompts}

    valid = [r for r in runs if r["judged"] and (r["text"] or "").strip() and r["prompt"] in prompt_by_id]
    t0 = min((dt.datetime.fromisoformat(r["at"]) for r in valid), default=None)
    for r in valid:
        r["round"] = int((dt.datetime.fromisoformat(r["at"]) - t0).total_seconds() // (ROUND_HOURS * 3600))
        r["set"] = (prompt_by_id[r["prompt"]]["tags"] or ["either"])[0]
    rounds = len({r["round"] for r in valid})
    aio = [r for r in runs if r["engine"] == "google-ai-overview" and r["judged"]]
    aio_shown = sum(1 for r in aio if (r["text"] or "").strip())

    results, coverage, set_counts = {}, {}, {}
    for qs, _ in QUESTION_SETS:
        subset = [r for r in valid if qs == "all" or r["set"] == qs]
        results[qs] = score(companies, subset)
        coverage[qs] = {key: sum(r["engine"] == key for r in subset) for key, _ in ENGINES}
        set_counts[qs] = sum(1 for p in prompts if qs == "all" or (p["tags"] or ["either"])[0] == qs)

    now = dt.datetime.now(dt.timezone.utc)
    last = max((dt.datetime.fromisoformat(r["at"]) for r in valid), default=now)
    updated_text = last.strftime("%-d %B %Y")
    questions = [{"question": p["value"], "set": (p["tags"] or ["either"])[0]} for p in prompts]
    stats, faq = headline_and_faq(results, companies, prompts, len(valid), rounds, updated_text)
    data = {
        "version": VERSION,
        "updated": now.isoformat(timespec="seconds"),
        "latest_answer": last.isoformat(timespec="seconds"),
        "updated_text": updated_text,
        "window_days": WINDOW_DAYS,
        "round_hours": ROUND_HOURS,
        "rounds": rounds,
        "answers": len(valid),
        "ai_overviews": {"shown": aio_shown, "searched": len(aio)},
        "min_mentions": MIN_MENTIONS,
        "engines": [{"key": k, "label": l} for k, l in ENGINES],
        "metrics": METRICS,
        "kinds": KINDS,
        "question_sets": [{"key": k, "label": l, "count": set_counts[k]} for k, l in QUESTION_SETS],
        "coverage": coverage,
        "companies": companies,
        "results": results,
        "stats": stats,
        "faq": faq,
        "questions": questions,
    }

    SITE.mkdir(parents=True, exist_ok=True)
    write_atomic(SITE / "data.json", json.dumps(data, separators=(",", ":")))
    write_atomic(SITE / "companies.json", json.dumps(companies, indent=1))
    write_atomic(SITE / "questions.json", json.dumps(questions, indent=1))
    write_atomic(SITE / "report.md", report_md(data, companies))
    kinds = {c["name"]: c for c in companies}
    answers, mentions = io.StringIO(), io.StringIO()
    w = csv.writer(mentions)
    w.writerow(["answered_at", "engine", "model", "question", "company", "position", "sentiment", "cites_company_site"])
    for r in valid:
        question = prompt_by_id[r["prompt"]]["value"]
        named = {n: {k: r["assess"].get(n, {}).get(k) for k in ("position", "sentiment")} for n in r["mentioned"]}
        answers.write(json.dumps({
            "answered_at": r["at"], "engine": r["engine"], "model": r["version"], "question": question,
            "answer": r["text"], "companies_named": named, "cited_urls": [c["url"] for c in r["cites"]],
        }) + "\n")
        for n, a in named.items():
            w.writerow([r["at"], r["engine"], r["version"], question, n, a["position"] or "", a["sentiment"] or "",
                        int(cites_company(r, [domain_of(d) for d in kinds.get(n, {}).get("domains", [])]))])
    write_atomic(SITE / "answers.jsonl", answers.getvalue())
    write_atomic(SITE / "mentions.csv", mentions.getvalue())
    write_atomic(SITE / "robots.txt", "User-agent: *\nAllow: /\n\nSitemap: https://aeobench.ai/sitemap.xml\n")
    write_atomic(SITE / "sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
                 f'<url><loc>https://aeobench.ai/</loc><lastmod>{last.date().isoformat()}</lastmod><changefreq>daily</changefreq></url></urlset>\n')
    shutil.copytree(BOARD / "fonts", SITE / "fonts", dirs_exist_ok=True)

    subprocess.run(["node", str(BOARD / "build.mjs")], check=True)
    print(f"board: {len(valid)} answers, {rounds} round(s), {len(companies)} companies, "
          f"leader {stats[0]['winner'] if stats else '-'}")


if __name__ == "__main__":
    main()
