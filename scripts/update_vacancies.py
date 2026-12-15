#!/usr/bin/env python3
"""Pull this week's vacancies for every house on the map, fresh from oxfordvacancies.com.

Usage:
    python3 scripts/update_vacancies.py

Runs by itself every week on GitHub (.github/workflows/vacancies.yml); you can also run it by hand.
It reads data/regions.json, and for every region with a "vacanciesCsv" it writes that file:
    name, has_vacancy, interview, updated, pulled
  - has_vacancy  1 if oxfordvacancies.com says "Has vacancies", else 0. (The site stopped showing how
                 many beds are open, so a yes/no is all there is. If a count ever comes back, add an
                 "open_beds" column: the map already shows it when present.)
  - interview    when the house interviews (e.g. "Mon 7:30pm"), as listed
  - updated      the date the house last updated its listing (YYYY-MM-DD)
  - pulled       the date this script ran (YYYY-MM-DD)
Regions that share a house list (Dallas, Collin, Denton) share one file.

For a region with a "contactPhonesCsv" it also refreshes that file: house name + the contact phone
oxfordvacancies.com lists publicly (numbers only, never names; owner's decision 2026-12-03).

It also keeps every house's men/women type in sync: if oxfordvacancies.com lists a house as a different
type than our houses.csv (e.g. Lake Worth was "Women" here but is a men's house, found 2026-12-14),
houses.csv is updated and a "TYPE CHANGED" line is printed. data/corrections.csv rows with field "gender"
still win, for the rare case where the source itself is wrong.

Only houses already in the region's houses.csv are written: a new house still needs adding by hand
(with its chapter from the owner). The script prints any it notices.
"""
import csv
import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
sys.path.insert(0, HERE)
from import_oxfordvacancies import (  # noqa: E402
    GENDER, apply_corrections, fetch_state, find_in_source, load_corrections, source_index, _norm)

FIELDS = ["name", "has_vacancy", "interview", "updated", "pulled"]


def iso(us_date):
    """'12/7/26' -> '2026-12-07' (blank if it can't be read)."""
    try:
        return datetime.datetime.strptime(us_date.strip(), "%m/%d/%y").date().isoformat()
    except (AttributeError, ValueError):
        return ""


def read_csv(path):
    with open(os.path.join(ROOT, path), newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_csv(path, header, rows):
    with open(os.path.join(ROOT, path), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def sync_types(houses_path, by_name, corrections):
    """Make each house's gender (Men / Women / Women & Children / Men & Children) match the source."""
    with open(os.path.join(ROOT, houses_path), newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fields, houses = reader.fieldnames, list(reader)
    changed = []
    for house in houses:
        src = find_in_source(house, by_name)
        if not src or not src.get("g"):
            continue
        want = {"name": house["name"], "gender": GENDER.get(src["g"], src["g"])}
        apply_corrections(want, corrections)
        if want["gender"] != house.get("gender"):
            changed.append(f"  TYPE CHANGED: {house['name']}: {house.get('gender')} -> {want['gender']}")
            house["gender"] = want["gender"]
    if changed:
        with open(os.path.join(ROOT, houses_path), "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
            w.writeheader()
            w.writerows(houses)
    print(f"{houses_path}: {len(changed)} house types changed")
    for c in changed:
        print(c)


def main():
    with open(os.path.join(ROOT, "data", "regions.json"), encoding="utf-8") as f:
        regions = json.load(f)["regions"]
    source = fetch_state()
    by_name = source_index(source)
    today = datetime.date.today().isoformat()

    corrections = load_corrections()
    for path in dict.fromkeys(r["housesCsv"] for r in regions if r.get("housesCsv")):
        sync_types(path, by_name, corrections)

    done = set()
    for region in regions:
        for kind in ("vacanciesCsv", "contactPhonesCsv"):
            out = region.get(kind)
            if not out or out in done:
                continue
            done.add(out)
            houses = read_csv(region["housesCsv"])
            rows, missing = [], []
            for house in houses:
                src = find_in_source(house, by_name)
                if not src:
                    missing.append(house["name"])
                if kind == "vacanciesCsv":
                    if src:
                        rows.append([house["name"], 1 if src.get("v") else 0, (src.get("iv") or "").strip(),
                                     iso(src.get("u") or ""), today])
                else:
                    rows.append([house["name"], (src or {}).get("cp", "").strip()])
            if kind == "vacanciesCsv":
                write_csv(out, FIELDS, rows)
                print(f"{out}: {len(rows)} houses, {sum(r[1] for r in rows)} with vacancies")
            else:
                write_csv(out, ["name", "contact_phone"], rows)
                print(f"{out}: {sum(1 for r in rows if r[1])} contact numbers")
            for n in missing:
                print(f"  CHECK: {n} not found on oxfordvacancies.com (renamed or delisted?)")
            if kind == "vacanciesCsv":
                names = {_norm(h["name"]) for h in houses}
                counties = {h.get("c") for h in source if _norm(h.get("n")) in names}
                for h in source:
                    if h.get("c") in counties and _norm(h.get("n")) not in names:
                        print(f"  NEW HOUSE? {h['n']} ({h.get('c')} County) is listed but isn't on the map yet")


if __name__ == "__main__":
    main()
