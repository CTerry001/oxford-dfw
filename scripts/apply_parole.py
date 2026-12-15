#!/usr/bin/env python3
"""Copy the weekly parole-spot calls onto the map.

Usage:
    python3 scripts/apply_parole.py calls.csv data/fort-worth/houses.csv

calls.csv is the "Calls" tab of the owner's private Google Sheet saved as CSV. Its header row has
House, Parole spot (Open / No / Taken, typed by hand), How many open (Downey only), Date called,
and (since 2026-12-13, filled by the sheet's texting script) Response and Response time.
Rows above the header (title, instructions, totals) are skipped.

The "Parole spot" column wins over the text reply, as in the sheet's own counters:
- "Open"        -> parole = the "How many open" number, or 1 if that's blank (every house has 1 spot
                   except Downey, which can have more).
- "Taken"/"No"  -> parole = 0.
- Blank         -> read the text reply: open if it reads as a yes ("yes", "yeah", "we do", "opening",
                   "has one") and doesn't say "full", "using", "taken" or "no"; 0 if it says no/full/using/taken;
                   anything else (e.g. "let me check") is printed as CHECK and skipped.
- Date: "Date called", else the reply's date, else today.
- No answer at all (or an unclear one) -> the house's old answer is cleared, so the map shows
                   nothing for it (owner, 2026-12-13: answers never carry over; every house is asked fresh
                   each week).

Only house names, parole answers and dates are copied: contact names and phone numbers in the
sheet never go into this public repo.
"""
import csv
import re
import sys
from datetime import datetime


def parse_date(s):
    for fmt in ("%m/%d/%y", "%m/%d/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s.strip(), fmt).date().isoformat()
        except ValueError:
            pass
    return None


YES = re.compile(r"\b(yes|yeah|we do|opening|has one)\b", re.I)
NO = re.compile(r"\b(no|full|using|taken)\b", re.I)


def read_reply(reply):
    """'open', 'taken' or None (unclear) for a text reply."""
    if NO.search(reply):
        return "taken"
    if YES.search(reply):
        return "open"
    return None


def main(calls_path, houses_path):
    lines = list(csv.reader(open(calls_path, newline="", encoding="utf-8")))
    head_i = next(i for i, r in enumerate(lines) if "House" in r and "Parole spot" in r)
    head = lines[head_i]
    col = {name: head.index(name) for name in head}
    many_col = next((i for n, i in col.items() if n.startswith("How many open")), None)

    with open(houses_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fields = list(reader.fieldnames)
        houses = list(reader)
    for extra in ("parole", "parole_date"):
        if extra not in fields:
            fields.append(extra)
    by_name = {re.sub(r"\W", "", h["name"].lower()): h for h in houses}

    changed, problems = [], []
    for r in lines[head_i + 1:]:
        if len(r) <= col["Parole spot"] or not r[col["House"]].strip():
            continue
        cell = lambda n: r[col[n]].strip() if n in col and len(r) > col[n] else ""
        name, answer = cell("House"), cell("Parole spot").lower()
        if answer == "no":
            answer = "taken"
        if answer in ("", "no answer"):
            reply = cell("Response")
            answer = read_reply(reply) if reply else None
            if reply and not answer:
                problems.append(f"{name}: unclear reply, left blank: {reply[:80]!r}")
            if not answer:
                h = by_name.get(re.sub(r"\W", "", name.lower()))
                if h and h.get("parole"):
                    changed.append(f"{h['name']}: no answer this week, old answer cleared")
                if h:
                    h["parole"], h["parole_date"] = "", ""
                continue
        h = by_name.get(re.sub(r"\W", "", name.lower()))
        if not h:
            problems.append(f"{name}: not in {houses_path}")
            continue
        date = parse_date(cell("Date called")) or parse_date(cell("Response time").split(" ")[0])
        if not date:  # forgot to fill in the date: use today
            date = datetime.now().date().isoformat()
        if answer == "open":
            many = r[many_col].strip() if many_col is not None and len(r) > many_col else ""
            value = str(int(float(many))) if many else "1"
        elif answer == "taken":
            value = "0"
        else:
            problems.append(f"{name}: unknown answer '{answer}'")
            continue
        if (h.get("parole"), h.get("parole_date")) != (value, date):
            changed.append(f"{h['name']}: {'open ' + value if value != '0' else 'taken'} ({date})")
        h["parole"], h["parole_date"] = value, date

    with open(houses_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(houses)
    print(f"{len(changed)} houses updated in {houses_path}")
    for c in changed:
        print("  " + c)
    for p in problems:
        print("  CHECK: " + p)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
