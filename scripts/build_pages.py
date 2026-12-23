#!/usr/bin/env python3
"""Write plain web pages that search engines and AI assistants can read.

The map (index.html) fills itself in with code after it loads, so many crawlers see an empty page.
This script writes the same facts as ordinary HTML, from the same files the map uses:

    /fort-worth/  /dallas/  /midland-odessa/     one page per area (every non-hidden region)
    /chapters/chapter-<n>/                       one page per chapter
    /houses/<house>-<city>/                      one page per house
    /fw-parole/  /dallas-parole/                 open parole spots (regions with "parolePage"),
                                                 from scripts/templates/parole.html
    /404.html                                    "page not found", with links to the areas
    /sitemap.xml                                 every page, with the date its content last changed

Run it after anything changes: the Monday robot runs it after the vacancy update, and it must be run
after publishing parole answers (scripts/apply_parole.py). It only reads data/ and rewrites the
folders above (houses/ and chapters/ are rebuilt from scratch, so closed houses disappear).

Every page shows each house's contact number (the one oxfordvacancies.com lists, refreshed weekly),
not the house phone, which goes unanswered (owner, 2026-12-22; numbers approved for Fort Worth 2026-12-03
and Dallas 2026-12-21). Areas without a contact-numbers file fall back to the house phone. Dues are left off on purpose:
people would read them as rent.

    python3 scripts/build_pages.py
"""
import csv
import html
import json
import os
import re
import shutil
import subprocess
from datetime import date, datetime

SITE = "https://oxfordchapters.com"  # the site's address, in this one place (a domain move changes only this)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
STALE_DAYS = 30    # same as the map's "Not updated since" warning
TODAY = date.today()
esc = html.escape


def read_csv(path):
    if not path:
        return []
    path = os.path.join(ROOT, path)
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]


def to_date(s):
    try:
        return datetime.strptime(s, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def long_date(d):
    return f"{d:%A}, {d:%B} {d.day}, {d.year}"


def short_date(d):
    return f"{d:%b} {d.day}, {d.year}"


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def version_tag():
    m = re.search(r"css/style\.css\?v=([0-9a-z]+)", open(os.path.join(ROOT, "index.html"), encoding="utf-8").read())
    return m.group(1) if m else "1"


def type_tag(gender):
    if re.search(r"child", gender, re.I):
        return "WC", "Women &amp; children", "W+C"
    if gender.lower().startswith("w"):
        return "W", "Women", "W"
    return "M", "Men", "M"


def tel(phone):
    return "tel:" + re.sub(r"[^\d+]", "", phone)


def maps_url(h):
    return "https://www.google.com/maps/search/?api=1&query=" + re.sub(
        r"\s+", "+", f"{h['address']}, {h['city']}, TX {h['zip']}")


def write(path, text):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8") as f:
        f.write(text)


# ---------------------------------------------------------------- data

def load():
    regions = json.load(open(os.path.join(ROOT, "data", "regions.json"), encoding="utf-8"))["regions"]
    areas = []
    for r in regions:
        if r.get("hidden") or not r.get("housesCsv"):
            continue
        houses = read_csv(r["housesCsv"])
        if r.get("counties"):  # a county view of a shared file
            county = json.load(open(os.path.join(ROOT, r["countiesJson"]), encoding="utf-8"))
            houses = [h for h in houses if county.get(h["name"]) in r["counties"]]
        vac = {v["name"]: v for v in read_csv(r.get("vacanciesCsv", ""))}
        pulled = max((to_date(v.get("pulled")) for v in vac.values() if to_date(v.get("pulled"))), default=None)
        contact = {c["name"]: c.get("contact_phone", "") for c in read_csv(r.get("contactPhonesCsv", ""))}
        short = r.get("menuName") or r["name"]
        short = re.sub(r"\s+Area$", "", short)
        area = {"id": r["id"], "slug": slug(re.sub(r"-area$", "", r["id"])), "short": short,
                "name": f"{short} area", "region": r, "pulled": pulled, "houses": []}
        for h in houses:
            v = vac.get(h["name"], {})
            p_date = to_date(h.get("parole_date"))
            parole = None
            if p_date and h.get("parole", "") != "":  # no time limit: kept until the next round replaces it
                parole = {"open": int(float(h["parole"] or 0)), "date": p_date}
            updated = to_date(v.get("updated"))
            h.update(area=area, vac=v, updated=updated, parole=parole, contact=contact.get(h["name"], ""),
                     slug=slug(f"{h['name']}-{h['city']}"),
                     stale=bool(updated and pulled and (pulled - updated).days > STALE_DAYS))
            area["houses"].append(h)
        area["houses"].sort(key=lambda h: h["name"].lower())
        areas.append(area)
    return areas


def last_change(h):
    """When this house's facts last changed: its listing update or its parole answer."""
    ds = [d for d in (h["updated"], h["parole"] and h["parole"]["date"], h["area"]["pulled"]) if d]
    return max(ds) if ds else TODAY


# ---------------------------------------------------------------- page parts

V = version_tag()


def page(path, title, description, body, crumbs=""):
    return f"""<!doctype html>
<!-- Written by scripts/build_pages.py. Don't edit by hand: change the data or the script. -->
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(description)}">
  <link rel="canonical" href="{SITE}{path}">
  <meta name="theme-color" content="#f4f5f7">
  <link rel="stylesheet" href="/css/style.css?v={V}">
  <link rel="stylesheet" href="/css/pages.css?v={V}">
  <!-- Anonymous visit counter: no cookies, no personal data (GoatCounter). -->
  <script data-goatcounter="https://oxfordchapters.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
</head>
<body>
  <main class="wrap">
    <nav class="crumbs"><a href="/">Map</a>{crumbs}</nav>
{body}
    <footer class="site">
      <p>Openings come from <a href="https://oxfordvacancies.com/" rel="noopener">oxfordvacancies.com</a>, where the houses list them, checked here every week. Parole spots: we ask the houses every week.</p>
      <p>Community-made by local Oxford House members. Not an official Oxford House, Inc. site.</p>
      <p><a href="/about/">New to Oxford House?</a> · <a href="/">Map</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></p>
    </footer>
  </main>
</body>
</html>
"""


def status_line(h):
    v, bits = h["vac"], []
    if v.get("has_vacancy") == "1":
        bits.append('<span class="yes">Has openings</span>')
    elif v.get("has_vacancy") == "0":
        bits.append('<span class="no">No openings listed</span>')
    if v.get("interview"):
        bits.append(f"Interviews {esc(v['interview'])}")
    if h["stale"]:
        bits.append(f'<span class="old">Listing not updated since {short_date(h["updated"])}</span>')
    elif h["updated"]:
        bits.append(f"Listing updated {short_date(h['updated'])}")
    p = h["parole"]
    if p and p["open"]:
        bits.append(f'<span class="yes">{"%d parole spots" % p["open"] if p["open"] > 1 else "Parole spot"} open</span> (asked {short_date(p["date"])})')
    return " · ".join(bits)


def chapter_link(h):
    c = h.get("chapter")
    return f'<a href="/chapters/chapter-{esc(c)}/">Chapter {esc(c)}</a>' if c else "No chapter on record"


def house_item(h, show_chapter=True):
    cls, _, label = type_tag(h["gender"])
    line = [f"{esc(h['address'])}, {esc(h['city'])} {esc(h['zip'])}"]
    if show_chapter:
        line.append(chapter_link(h))
    phone = h["contact"] or h.get("phone")  # the contact number from oxfordvacancies.com, else the house phone
    if phone:
        line.append(f'<a href="{tel(phone)}">{esc(phone)}</a>')
    return f"""        <li>
          <span class="name"><a href="/houses/{h['slug']}/">{esc(h['name'])}</a><span class="tag {cls}">{label}</span></span>
          <span class="line">{' · '.join(line)}</span>
          <span class="status">{status_line(h)}</span>
        </li>"""


def counts(houses):
    n_open = sum(1 for h in houses if h["vac"].get("has_vacancy") == "1")
    n_parole = sum(1 for h in houses if h["parole"] and h["parole"]["open"])
    return n_open, n_parole


def plural(n, word, words=None):
    return f"{n} {word if n == 1 else (words or word + 's')}"


# ---------------------------------------------------------------- pages

def area_page(a, chapters_in_area):
    hs = a["houses"]
    n_open, n_parole = counts(hs)
    cities = {}
    for h in hs:
        cities.setdefault(h["city"], []).append(h)
    intro = (f"{plural(len(hs), 'Oxford House')} in the {esc(a['name'])}: "
             f"{n_open} {'has' if n_open == 1 else 'have'} openings this week"
             + (f", and {n_parole} {'has' if n_parole == 1 else 'have'} an open parole spot." if n_parole else "."))
    checked = f'Openings last checked {long_date(a["pulled"])}.' if a["pulled"] else ""
    parole_page = a["region"].get("parolePage")
    btns = [f'<a class="btn primary" href="https://oxfordvacancies.com/Apply" rel="noopener">Apply on oxfordvacancies.com</a>',
            f'<a class="btn" href="/?region={a["id"]}">Open the map</a>']
    if parole_page:
        btns.insert(1, f'<a class="btn" href="/{parole_page}">Open parole spots</a>')
    sections = []
    for city in sorted(cities, key=lambda c: (-len(cities[c]), c)):
        sections.append(f"""    <section class="card">
      <h2>{esc(city)} ({len(cities[city])})</h2>
      <ul class="houses">
{chr(10).join(house_item(h) for h in cities[city])}
      </ul>
    </section>""")
    chap = ", ".join(f'<a href="/chapters/chapter-{c}/">Chapter {c}</a>' for c in chapters_in_area)
    body = f"""    <header class="page-head">
      <span class="eyebrow">Oxford House · {esc(a['short'])}</span>
      <h1>Oxford Houses in the {esc(a['name'])}</h1>
      <p>{intro}</p>
      <p class="checked">{checked}</p>
      <div class="btns">{''.join(btns)}</div>
    </header>
{chr(10).join(sections)}
    <section class="card">
      <h2>Chapters</h2>
      <p>Houses near each other form a chapter. {chap}.</p>
      <p>This list isn't complete. For every Oxford House in Texas and beyond, search <a href="https://oxfordvacancies.com/" rel="noopener">oxfordvacancies.com</a>.</p>
    </section>"""
    title = f"Oxford House openings in the {a['name']}, TX" + (f" (updated {short_date(a['pulled'])})" if a["pulled"] else "")
    desc = (f"All {len(hs)} Oxford Houses (sober living) in the {a['name']}, Texas, with this week's openings, "
            f"parole spots, addresses and phone numbers. Updated weekly.")
    return page(f"/{a['slug']}/", title, desc, body, f' › <a href="/{a["slug"]}/">{esc(a["short"])}</a>')


def chapter_page(cid, hs, a):
    n_open, n_parole = counts(hs)
    cities = sorted({h["city"] for h in hs})
    body = f"""    <header class="page-head">
      <span class="eyebrow">Oxford House · {esc(a['short'])}</span>
      <h1>Oxford House Chapter {esc(cid)}</h1>
      <p>{plural(len(hs), 'house')} in {esc(', '.join(cities))}. {n_open} {'has' if n_open == 1 else 'have'} openings this week{f", and {n_parole} {'has' if n_parole == 1 else 'have'} an open parole spot" if n_parole else ""}.</p>
      <p class="checked">{f'Openings last checked {long_date(a["pulled"])}.' if a["pulled"] else ''}</p>
      <div class="btns"><a class="btn" href="/?region={a['id']}">See the chapter on the map</a><a class="btn" href="/{a['slug']}/">All {esc(a['short'])} houses</a></div>
    </header>
    <section class="card">
      <h2>Houses in Chapter {esc(cid)}</h2>
      <ul class="houses">
{chr(10).join(house_item(h, show_chapter=False) for h in hs)}
      </ul>
    </section>"""
    title = f"Oxford House Chapter {cid} ({a['short']}, TX): houses and openings"
    desc = f"The {len(hs)} Oxford Houses in Chapter {cid} ({', '.join(cities)}), with this week's openings and phone numbers."
    return page(f"/chapters/chapter-{cid}/", title, desc, body,
                f' › <a href="/{a["slug"]}/">{esc(a["short"])}</a> › Chapter {esc(cid)}')


def house_page(h, same_chapter):
    a, v, p = h["area"], h["vac"], h["parole"]
    _, kind, _ = type_tag(h["gender"])
    facts = [("House for", kind),
             ("Address", f'<a href="{maps_url(h)}" rel="noopener">{esc(h["address"])}, {esc(h["city"])}, TX {esc(h["zip"])}</a>')]
    if h["contact"]:
        facts.append(("Call or text", f'<a href="{tel(h["contact"])}">{esc(h["contact"])}</a>'))
    elif h.get("phone"):
        facts.append(("House phone", f'<a href="{tel(h["phone"])}">{esc(h["phone"])}</a>'))
    facts.append(("Chapter", chapter_link(h)))
    facts.append(("Area", f'<a href="/{a["slug"]}/">{esc(a["name"])}</a>'))
    if v.get("has_vacancy") in ("0", "1"):
        o = '<span class="yes">Has openings</span>' if v["has_vacancy"] == "1" else '<span class="no">No openings listed</span>'
        if h["stale"]:
            o += f' · <span class="old">listing not updated since {short_date(h["updated"])}</span>'
        elif h["updated"]:
            o += f" · listing updated {short_date(h['updated'])}"
        facts.append(("Openings", f'<span class="status">{o}</span>'))
    if v.get("interview"):
        facts.append(("Interviews", esc(v["interview"])))
    if p:
        facts.append(("Parole spot", f'<span class="status">{"<span class=yes>Open</span>" if p["open"] else "Taken"} (asked {short_date(p["date"])})</span>'))
    others = [o for o in same_chapter if o is not h]
    other_html = ""
    if others:
        other_html = f"""    <section class="card">
      <h2>Other houses in Chapter {esc(h['chapter'])}</h2>
      <ul class="houses">
{chr(10).join(house_item(o, show_chapter=False) for o in others)}
      </ul>
    </section>"""
    body = f"""    <header class="page-head">
      <span class="eyebrow">Oxford House · {esc(h['city'])}, TX</span>
      <h1>Oxford House {esc(h['name'])}</h1>
      <p>{ {'Men': "A men's Oxford House", 'Women': "A women's Oxford House"}.get(kind, 'An Oxford House for women and children') } (self-run, self-supported sober living) in {esc(h['city'])}, Texas.</p>
      <p class="checked">Last checked {long_date(last_change(h))}.</p>
    </header>
    <section class="card">
      <dl class="facts">
{chr(10).join(f'        <dt>{k}</dt><dd>{val}</dd>' for k, val in facts)}
      </dl>
      <div class="btns"><a class="btn primary" href="https://oxfordvacancies.com/Apply" rel="noopener">Apply on oxfordvacancies.com</a><a class="btn" href="{maps_url(h)}" rel="noopener">Directions</a><a class="btn" href="/?region={a['id']}">See it on the map</a></div>
    </section>
{other_html}"""
    title = f"Oxford House {h['name']} · {h['city']}, TX · openings and phone"
    desc = (f"Oxford House {h['name']}: {kind.lower().replace('&amp;', 'and')} sober living at {h['address']}, {h['city']}, TX "
            f"{h['zip']}. Chapter {h.get('chapter') or 'unknown'}. This week's openings and phone number.")
    return page(f"/houses/{h['slug']}/", title, desc, body,
                f' › <a href="/{a["slug"]}/">{esc(a["short"])}</a> › {esc(h["name"])}')


def parole_page(a, template):
    region = a["region"]
    path = "/" + region["parolePage"]
    open_ = sorted((h for h in a["houses"] if h["parole"] and h["parole"]["open"]),
                   key=lambda h: (h["city"], h["name"]))
    asked = [h["parole"]["date"] for h in a["houses"] if h["parole"]]
    latest = max(asked) if asked else None
    label = "Fort Worth &amp; Burleson" if a["id"] == "fort-worth" else esc(a["short"])
    if not asked:
        sub, items, hidden = "Not checked recently.", (
            '      <li class="empty"><b>No current information</b>This week\'s answers aren\'t in yet. '
            'Try again soon, or see oxfordvacancies.com.</li>'), " hidden"
    else:
        sub, hidden = f"Updated {latest:%A}, {latest:%B} {latest.day}. Spots change every week.", ""
        if not open_:
            items = '      <li class="empty"><b>No open parole spots this week</b>Check back next week.</li>'
        else:
            rows = []
            for h in open_:
                cls, _, lab = type_tag(h["gender"])
                phone = h["contact"] or h["phone"]
                n = h["parole"]["open"]
                rows.append(f"""      <li class="house" data-g="{'M' if cls == 'M' else 'W'}">
        <div class="top"><h2>{esc(h['name'])}</h2><span class="tag {cls}">{lab}</span>
          <span class="spots">{f'{n} spots open' if n > 1 else '1 spot open'}</span></div>
        <a class="addr" href="{maps_url(h)}" target="_blank" rel="noopener">{esc(h['address'])}, {esc(h['city'])} {esc(h['zip'])}</a>
        <div class="actions">
          {f'<a class="btn primary" href="{tel(phone)}">Call or text {esc(phone)}</a>' if phone else ''}
          <a class="btn" href="{maps_url(h)}" target="_blank" rel="noopener">Map</a>
        </div>
      </li>""")
            items = "\n".join(rows)
    spots = sum(h["parole"]["open"] for h in open_)
    center = region.get("center", [0, 0])
    fill = {
        "TITLE": f"Open Parole Spots · {a['short']} Oxford Houses" + (f" (updated {short_date(latest)})" if latest else ""),
        "DESCRIPTION": f"Oxford Houses in the {a['name']} with an open parole spot this week, with contact numbers. Asked weekly.",
        "CANONICAL": SITE + path, "AREA_LABEL": label, "AREA_SLUG": a["slug"], "AREA_SHORT": esc(a["short"]),
        "SUB": sub, "SUMMARY_HIDDEN": hidden, "N_SPOTS": str(spots),
        "N_TEXT": f"open parole spot{'' if spots == 1 else 's'} in {plural(len(open_), 'house')}",
        "LIST": items, "DATA_DIR": os.path.dirname(region["housesCsv"]),
        "PER_HOUSE": "Each house has 1 parole spot; Downey can have more." if a["id"] == "fort-worth" else "Each house has 1 parole spot.",
        "CENTER": json.dumps([center[1], center[0]]),  # regions.json has [lat, lng]; the map code wants [lng, lat]
        "NEAR_KM": "60" if a["id"] == "fort-worth" else "100",
    }
    out = template
    for k, val in fill.items():
        out = out.replace("{{" + k + "}}", val)
    assert "{{" not in out, re.findall(r"\{\{\w+\}\}", out)
    return path, out


def not_found(areas):
    links = "".join(f'<li><a href="/{a["slug"]}/">Oxford Houses in the {esc(a["name"])}</a></li>' for a in areas)
    body = f"""    <header class="page-head">
      <h1>Page not found</h1>
      <p>This page doesn't exist, or the house has closed or changed its name.</p>
    </header>
    <section class="card">
      <ul class="links">{links}<li><a href="/about/">New to Oxford House?</a></li></ul>
    </section>"""
    return page("/404.html", "Page not found · Oxford House map", "Page not found.", body)


def git_date(path):
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%cs", "--", path], cwd=ROOT,
                             capture_output=True, text=True).stdout.strip()
        return to_date(out) or TODAY
    except OSError:
        return TODAY


def main():
    areas = load()
    for d in ("houses", "chapters"):
        shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)
    sitemap = [("/", max((a["pulled"] for a in areas if a["pulled"]), default=TODAY)),
               ("/about/", git_date("about/index.html"))]
    template = open(os.path.join(ROOT, "scripts", "templates", "parole.html"), encoding="utf-8").read()
    n_pages = 0
    for a in areas:
        by_chapter = {}
        for h in a["houses"]:
            if h.get("chapter"):
                by_chapter.setdefault(h["chapter"], []).append(h)
        order = sorted(by_chapter, key=lambda c: int(c) if c.isdigit() else 999)
        write(f"{a['slug']}/index.html", area_page(a, order))
        sitemap.append((f"/{a['slug']}/", a["pulled"] or TODAY))
        for c in order:
            hs = by_chapter[c]
            write(f"chapters/chapter-{c}/index.html", chapter_page(c, hs, a))
            sitemap.append((f"/chapters/chapter-{c}/", max(last_change(h) for h in hs)))
        for h in a["houses"]:
            write(f"houses/{h['slug']}/index.html", house_page(h, by_chapter.get(h.get("chapter"), [])))
            sitemap.append((f"/houses/{h['slug']}/", last_change(h)))
        n_pages += 1 + len(order) + len(a["houses"])
        if a["region"].get("parolePage"):
            path, text = parole_page(a, template)
            write(path.strip("/") + "/index.html", text)
            dates = [h["parole"]["date"] for h in a["houses"] if h["parole"]]
            sitemap.append((path, max(dates) if dates else TODAY))
            n_pages += 1
    write("404.html", not_found(areas))
    for p in ("privacy.html", "terms.html"):
        sitemap.append(("/" + p, git_date(p)))
    for p in ("handouts/fort-worth-chapters.pdf", "handouts/dallas-citywide-chapters-page-1.png"):
        if os.path.exists(os.path.join(ROOT, p)):
            sitemap.append(("/" + p, git_date(p)))
    write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n'
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(f"  <url><loc>{SITE}{esc(u)}</loc><lastmod>{d.isoformat()}</lastmod></url>\n" for u, d in sitemap)
          + "</urlset>\n")
    print(f"{n_pages} pages written; sitemap has {len(sitemap)} addresses")


if __name__ == "__main__":
    main()
