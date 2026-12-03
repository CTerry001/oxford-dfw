#!/usr/bin/env python3
"""Get this week's contact numbers for every house in a region, fresh from oxfordvacancies.com.

Usage:
    python3 scripts/fetch_contacts.py data/fort-worth/houses.csv private/fort-worth-contacts.csv [data/fort-worth/contact-phones.csv]

Houses change their contact person and number from week to week, so run this right before texting
or calling. It writes one row per house in houses.csv:
    name, contact_name, contact_phone, contact_notes, house_phone, open_beds, site_updated
and prints every number that changed since the last run, plus houses it couldn't find.

The output holds people's names and personal cell numbers: it must stay OUT of the public repo.
The private/ folder is git-ignored for this reason.

The optional third file is PUBLIC (it's committed and shown on oxfordchapters.com/fw-parole/): just
house name + the contact phone, the same number oxfordvacancies.com lists publicly (owner's decision,
2026-12-03). No contact names, no notes.
"""
import csv
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from import_oxfordvacancies import fetch_state  # noqa: E402

FIELDS = ["name", "contact_name", "contact_phone", "contact_notes", "house_phone", "open_beds", "site_updated"]
norm = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())


def main(houses_path, out_path, public_path=None):
    with open(houses_path, newline="", encoding="utf-8") as f:
        houses = list(csv.DictReader(f))
    source = fetch_state()
    by_name = {}
    for h in source:
        by_name.setdefault(norm(h.get("n")), []).append(h)

    old = {}
    if os.path.exists(out_path):
        with open(out_path, newline="", encoding="utf-8") as f:
            old = {r["name"]: r for r in csv.DictReader(f)}

    rows, missing, changes = [], [], []
    for house in houses:
        found = by_name.get(norm(house["name"]), [])
        # Same name elsewhere in Texas: pick the one with this house's ZIP.
        same_zip = [h for h in found if house["zip"] and house["zip"] in (h.get("a") or "")]
        src = (same_zip or found)[0] if len(same_zip) == 1 or len(found) == 1 else None
        if not src:
            missing.append(house["name"])
            rows.append({"name": house["name"], "house_phone": house.get("phone", "")})
            continue
        row = {"name": house["name"], "contact_name": (src.get("cn") or "").strip(),
               "contact_phone": (src.get("cp") or "").strip(), "contact_notes": (src.get("pref") or "").strip(),
               "house_phone": (src.get("p") or "").strip(), "open_beds": src.get("v", ""),
               "site_updated": src.get("u") or ""}
        rows.append(row)
        before = old.get(house["name"])
        if before and (before.get("contact_phone"), before.get("contact_name")) != (row["contact_phone"], row["contact_name"]):
            changes.append(f"{house['name']}: {before.get('contact_name')} {before.get('contact_phone')}"
                           f"  ->  {row['contact_name']} {row['contact_phone']}")

    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)
    if public_path:
        with open(public_path, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(["name", "contact_phone"])
            w.writerows([r["name"], r.get("contact_phone", "")] for r in rows)
        print(f"Public contact phones (numbers only) written to {public_path}")
    no_phone = [r["name"] for r in rows if r["name"] not in missing and not r.get("contact_phone")]
    print(f"{len(rows) - len(missing)} of {len(rows)} houses' contacts written to {out_path}")
    print(f"{len(changes)} contact changes since the last run" if old else "(first run: nothing to compare)")
    for c in changes:
        print("  CHANGED: " + c)
    for n in missing:
        print(f"  CHECK: {n} not found on oxfordvacancies.com (renamed or delisted?)")
    for n in no_phone:
        print(f"  CHECK: {n} has no contact phone listed")
    names = {norm(h["name"]) for h in houses}
    counties = {h.get("c") for h in source if norm(h.get("n")) in names}
    new = [h["n"] for h in source if h.get("c") in counties and norm(h.get("n")) not in names]
    for n in new:
        print(f"  NEW HOUSE? {n} is listed in the same counties but isn't on the map yet")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    main(*sys.argv[1:])
