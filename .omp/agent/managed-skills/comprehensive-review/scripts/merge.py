#!/usr/bin/env python3
"""Merge the reviewer OUT files in DIR into DIR/review.json and DIR/draft.md.

Usage: merge.py DIR --model MODEL --thinking LEVEL [--task-suffix SUFFIX]

MODEL and THINKING are the lead's own, for the comprehensive-review attribution.
SUFFIX is the suffix of the reviewers' task names (`Code2581702` -> `2581702`,
`Code2581702r2` -> `2581702r2`); with it, each reviewer's attribution line is
rewritten from the model and thinking level its session log records.

Inputs in DIR:
  pr.json, pr.diff, roster.txt (reviewer names, one per line), <reviewer>.json
Optional:
  overall.txt        the drivers clause of the OVERALL line (lead-written)
  merge-groups.json  [["code-1", "failure-2"], ...] ids at one anchor that raise
                     the same issue; joined with ---
  anchor-fixes.json  {"code-1": {"line": 42}} manual anchor or severity fixes
  runtime.json       {"reviewer-code": ["model", "thinking"]}; overrides the
                     session-log lookup
Outputs: review.json, draft.md, summary.svg, summary.png (macOS), runtime.json (when looked up)
"""
import argparse
import glob
import html
import json
import os
import pathlib
import re
import subprocess
import sys

SEV_ORDER = {"critical": 0, "major": 1, "minor": 2}
CHANGES = ("NEEDS CHANGES", "NEEDS OPTIMIZATION", "DOCS NEED UPDATE", "CONSTITUTION VIOLATION")
DISCUSS = ("NEEDS DISCUSSION", "DOCS NEED DISCUSSION", "NEEDS BENCHMARKING")
# Task-name prefix of each roster agent (SKILL.md, step 3).
PREFIX = {
    "reviewer-code": "Code",
    "reviewer-security": "Sec",
    "reviewer-performance": "Perf",
    "reviewer-failure": "Fail",
    "reviewer-observability": "Obs",
    "reviewer-test": "Test",
    "reviewer-simplicity": "Simp",
    "ponytail-reviewer": "Pony",
    "reviewer-intent": "Intent",
}
FOOTER = re.compile(r"(\*\*)?🤖 by `[^`]+`, running `[^`]+` on `[^`]+` thinking\.(\*\*)?")


def parse_diff(text):
    """Return {path: {"RIGHT": {line: hunk}, "LEFT": {line: hunk}}}."""
    files, path, hunk, in_hunk = {}, None, 0, False
    old = new = 0
    for raw in text.splitlines():
        if raw.startswith("diff --git "):
            path = re.match(r"diff --git a/(.*) b/(.*)$", raw).group(2)
            files[path] = {"RIGHT": {}, "LEFT": {}}
            in_hunk = False
            continue
        if path is None:
            continue
        m = re.match(r"@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@", raw)
        if m:
            old, new = int(m.group(1)), int(m.group(2))
            hunk += 1
            in_hunk = True
            continue
        if not in_hunk:
            continue  # this file's headers (index, mode, ---/+++)
        if raw.startswith("+"):
            files[path]["RIGHT"][new] = hunk
            new += 1
        elif raw.startswith("-"):
            files[path]["LEFT"][old] = hunk
            old += 1
        elif raw.startswith(" "):
            files[path]["RIGHT"][new] = hunk
            files[path]["LEFT"][old] = hunk
            old += 1
            new += 1
    return files


def session_runtime(roster, suffix):
    """Model and thinking level each reviewer's session log records."""
    found = {}
    for name in roster:
        prefix = PREFIX.get(name)
        if not prefix:
            continue
        logs = glob.glob(os.path.expanduser(f"~/.omp/agent/sessions/*/*/{prefix}{suffix}.jsonl"))
        if not logs:
            continue
        text = pathlib.Path(max(logs, key=os.path.getmtime)).read_text()
        model = re.search(r'"model":"([^"]*/[^"]*)"', text)
        thinking = re.search(r'"thinkingLevel":"([^"]*)"', text)
        if model:
            found[name] = [model.group(1), thinking.group(1) if thinking else "default"]
    return found


def overall_verdict(results, roster):
    missing = [r for r in roster if r not in results]
    incomplete = [n for n, r in results.items() if r.get("status") != "complete"]
    if missing or incomplete:
        return "INCOMPLETE", missing + incomplete
    verdicts = [(r.get("verdict") or "").upper() for r in results.values()]
    if any(c in v for v in verdicts for c in CHANGES):
        return "NEEDS CHANGES", []
    if any(c in v for v in verdicts for c in DISCUSS):
        return "NEEDS DISCUSSION", []
    return "READY FOR MERGE", []


def prefix_severity(body, sev):
    label = {"critical": "**Critical:**", "major": "**Major:**", "minor": "**Minor:**"}.get(sev)
    body = re.sub(r"^\s*\*\*(Critical|Major|Minor):\*\*\s*", "", body, flags=re.I)
    return f"{label} {body}" if label else body


def write_summary_card(directory, verdict, tallies):
    height = 126 + 34 * len(tallies)
    peak = max((count for _, _, count in tallies), default=1) or 1
    verdict_color = {"READY FOR MERGE": "#176841", "NEEDS DISCUSSION": "#805600"}.get(verdict, "#a3322a")
    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="880" height="{height}" viewBox="0 0 880 {height}">',
        '<title>Comprehensive review summary</title>',
        f'<rect width="880" height="{height}" fill="#f6f8fb"/>',
        '<g font-family="sans-serif" fill="#172337">',
        '<text x="24" y="33" font-size="16" font-weight="bold">Comprehensive review</text>',
        f'<text x="24" y="70" font-size="29" font-weight="bold" fill="{verdict_color}">{html.escape(verdict)}</text>',
        '<path d="M24 87H856" stroke="#c8d2df"/>',
        '<g font-size="13" fill="#526071">',
        '<text x="24" y="110">Reviewer</text><text x="284" y="110">Verdict</text>',
        '<text x="856" y="110" text-anchor="end">Findings</text></g>',
    ]
    for index, (name, status, count) in enumerate(tallies):
        y = 135 + 34 * index
        label = status if len(status) <= 35 else status[:34] + "…"
        color = "#a3322a" if status == "MISSING" or any(phrase in status.upper() for phrase in CHANGES) else "#172337"
        svg.extend([
            f'<text x="24" y="{y}" font-size="15">{html.escape(name)}</text>',
            f'<text x="284" y="{y}" font-family="monospace" font-size="14" fill="{color}">{html.escape(label)}</text>',
            f'<text x="856" y="{y}" text-anchor="end" font-size="15">{count:,}</text>',
        ])
        if count:
            bar = max(1, 166 * count // peak)
            svg.append(f'<rect x="642" y="{y - 9}" width="{bar}" height="6" rx="3" fill="#52749d"/>')
    svg_path = directory / "summary.svg"
    svg_path.write_text("\n".join([*svg, "</g></svg>", ""]), encoding="utf-8")
    sips = pathlib.Path("/usr/bin/sips")
    if sips.is_file():
        subprocess.run([sips, "-s", "format", "png", svg_path, "--out", directory / "summary.png"],
                       check=True, stdout=subprocess.DEVNULL)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dir")
    ap.add_argument("--model", required=True)
    ap.add_argument("--thinking", required=True)
    ap.add_argument("--task-suffix")
    a = ap.parse_args()
    d = pathlib.Path(a.dir).expanduser()
    head = json.loads((d / "pr.json").read_text())["head"]["sha"]
    diff = parse_diff((d / "pr.diff").read_text())
    roster = [l.strip() for l in (d / "roster.txt").read_text().splitlines() if l.strip()]
    read = lambda f, default: json.loads((d / f).read_text()) if (d / f).exists() else default
    groups, fixes = read("merge-groups.json", []), read("anchor-fixes.json", {})

    runtime = session_runtime(roster, a.task_suffix) if a.task_suffix else {}
    runtime.update(read("runtime.json", {}))
    if runtime:
        (d / "runtime.json").write_text(json.dumps(runtime, indent=1))

    results = {}
    for name in roster:
        p = d / f"{name}.json"
        if not p.exists():
            continue
        # strict=False: some reviewers write raw newlines inside JSON strings
        r = json.loads(p.read_text(), strict=False)
        if name in runtime:
            model, thinking = runtime[name]
            line = f"**🤖 by `{name}`, running `{model}` on `{thinking}` thinking.**"
            r["summary"] = FOOTER.sub(line, r.get("summary", ""))
            for c in r.get("comments", []) + r.get("file_comments", []):
                c["body"] = FOOTER.sub(line, c["body"])
        results[name] = r

    report, comments = [], []
    for name in roster:
        r = results.get(name)
        if not r:
            continue
        if r.get("head") and r["head"] != head:
            report.append(f"WARN {name} reviewed head {r['head']} != {head}")
        for kind, key in (("line", "comments"), ("file", "file_comments")):
            for c in r.get(key, []):
                c = dict(c, _reviewer=name, _kind=kind)
                if name == "ponytail-reviewer":
                    c["severity"] = "minor"  # cuts never block (SKILL.md, severity rules)
                c.update(fixes.get(c.get("id"), {}))
                comments.append(c)

    for c in comments:
        if c["_kind"] != "line":
            if c["path"] not in diff:
                report.append(f"BAD-PATH {c['id']} {c['path']} (file comment not in diff)")
            continue
        side = c.get("side", "RIGHT")
        f = diff.get(c["path"])
        if f is None:
            report.append(f"BAD-PATH {c['id']} {c['path']}")
            c["_kind"] = "file"
            continue
        h = f[side].get(c.get("line"))
        if h is None:
            report.append(f"MOVED-TO-FILE {c['id']} {c['path']}:{c.get('line')} {side} not in a hunk")
            c["_kind"] = "file"
            continue
        sl = c.get("start_line")
        if sl and (sl >= c["line"] or f[side].get(sl) != h):
            report.append(f"DROPPED-START {c['id']} start_line {sl} invalid for line {c['line']}")
            c.pop("start_line", None)

    by_id = {c["id"]: c for c in comments}
    for g in groups:
        first = by_id[g[0]]
        first["body"] = "\n\n---\n\n".join(prefix_severity(by_id[i]["body"], by_id[i].get("severity")) for i in g)
        first["severity"] = min((by_id[i].get("severity", "minor") for i in g), key=lambda s: SEV_ORDER.get(s, 3))
        first["_joined"] = True
        first["_reviewer"] = "+".join(by_id[i]["_reviewer"] for i in g)
        for i in g[1:]:
            by_id[i]["_dropped"] = True
    comments = [c for c in comments if not c.get("_dropped")]

    seen = {}
    for c in comments:
        if c["_kind"] == "line":
            seen.setdefault((c["path"], c["line"], c.get("side", "RIGHT")), []).append(c["id"])
    for (path, line, _side), ids in seen.items():
        if len(ids) > 1:
            report.append(f"CO-LOCATED {path}:{line} {ids}: join them in merge-groups.json if they raise one issue")

    comments.sort(key=lambda c: (SEV_ORDER.get(c.get("severity", "minor"), 3), c["path"], c.get("line") or 0))

    verdict, why = overall_verdict(results, roster)
    event = "APPROVE" if verdict == "READY FOR MERGE" else "COMMENT"
    drivers = (d / "overall.txt").read_text().strip() if (d / "overall.txt").exists() else ""
    attribution = f"**🤖 by `comprehensive-review`, running `{a.model}` on `{a.thinking}` thinking.**"
    tallies = []
    blocks = []
    for name in roster:
        r = results.get(name)
        if not r:
            tallies.append((name, "MISSING", 0))
            continue
        n = len(r.get("comments", [])) + len(r.get("file_comments", []))
        tallies.append((name, str(r.get("verdict", "?")), n))
        if r.get("summary"):
            blocks.append(
                f"<details>\n<summary><code>{name}: {r.get('verdict', '?')}</code></summary>\n\n"
                f"{r['summary'].strip()}\n\n</details>"
            )
    rows = ["| Reviewer | Verdict | Comments |", "|---|---|---|",
            *(f"| {name} | {status} | {count} |" for name, status, count in tallies)]
    body = "\n\n".join([f"**{verdict}**" + (f": {drivers}" if drivers else ""), attribution, "\n".join(rows), *blocks])

    posted = []
    for c in comments:
        text = c["body"] if c.get("_joined") else prefix_severity(c["body"], c.get("severity"))
        out = {"path": c["path"], "body": text}
        if c["_kind"] == "line":
            out["line"] = c["line"]
            out["side"] = c.get("side", "RIGHT")
            if c.get("start_line"):
                out["start_line"] = c["start_line"]
                out["start_side"] = out["side"]
        else:
            out["subject_type"] = "file"
        posted.append(out)

    review = {"commit_id": head, "event": event, "body": body, "comments": posted}
    (d / "review.json").write_text(json.dumps(review, indent=2, ensure_ascii=False))

    lines = [f"OVERALL: {verdict}" + (f" ({', '.join(why)})" if why else "") + f"  event={event}", "", *rows, ""]
    for c in comments:
        text = re.sub(r"^\s*\*\*[^*]+\*\*\s*", "", c["body"]).strip()
        first = re.split(r"(?<=[.!?])\s", text, maxsplit=1)[0]
        loc = f"{c['path']}:{c.get('line')}" if c["_kind"] == "line" else f"{c['path']} (file)"
        lines.append(f"- {loc} [{c.get('severity')}] ({c['_reviewer']}) {first[:220]}")
    lines += ["", "Unsubstantiated:"]
    for name in roster:
        for u in (results.get(name) or {}).get("unsubstantiated", []):
            lines.append(f"- ({name}) {u}")
    lines += ["", "Footers:", *(f"- {n}: {m} on {t}" for n, (m, t) in runtime.items())]
    missing_footer = [n for n in roster if n in results and n not in runtime]
    if missing_footer:
        lines.append(f"- not looked up (reviewer's own footer kept): {', '.join(missing_footer)}")
    lines += ["", "Anchor report:", *report]
    (d / "draft.md").write_text("\n".join(lines) + "\n")
    write_summary_card(d, verdict, tallies)
    print("\n".join(lines))


if __name__ == "__main__":
    sys.exit(main())
