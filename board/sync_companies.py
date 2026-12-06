#!/usr/bin/env python3
"""Make Elmo's tracked companies match board/companies.json: add the missing, update domains and aliases.

Elmo re-judges stored answers for each company added or changed, so new companies get
scores for the whole window. Removing a company is left to a person.
"""
import json, pathlib, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
BRAND = "aeobench"
API = "http://127.0.0.1:3000/api/v1"
key = next(l.split("=", 1)[1].split(",")[0].strip() for l in open(ROOT / "deploy" / ".env") if l.startswith("ADMIN_API_KEYS="))


def call(method, path, body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.loads(res.read() or b"null")


have, page = {}, 1
while True:
    res = call("GET", f"/competitors?brandId={BRAND}&limit=100&page={page}")
    for c in res["data"]:
        have[c["name"]] = c
    if page >= res["pagination"].get("totalPages", 1):
        break
    page += 1

added = changed = 0
for c in json.load(open(ROOT / "board" / "companies.json")):
    cur = have.get(c["name"])
    if cur is None:
        call("POST", "/competitors", {"brandId": BRAND, "name": c["name"], "domains": c["domains"], "aliases": c["aliases"]})
        added += 1
    elif sorted(cur.get("domains") or []) != sorted(c["domains"]) or sorted(cur.get("aliases") or []) != sorted(c["aliases"]):
        call("PATCH", f"/competitors/{cur['id']}", {"domains": c["domains"], "aliases": c["aliases"]})
        changed += 1
print(f"companies: {added} added, {changed} updated, {len(have) + added} tracked")
