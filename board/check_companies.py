#!/usr/bin/env python3
"""Check board/companies.json: run on every pull request, and on the server before it takes a new list.

Usage: python3 board/check_companies.py [FILE]   (default board/companies.json; - reads stdin)
"""
import json, os, pathlib, re, sys

KINDS = {"software", "suite", "agency"}
FIELDS = {"name", "kind", "domains", "aliases", "says"}
DOMAIN = re.compile(r"^(?!www\.)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")


def check(companies):
    errors = []
    if not isinstance(companies, list):
        return ["the file must be a JSON list of companies"]
    names, domains = {}, {}
    for i, c in enumerate(companies, 1):
        where = f"entry {i}"
        if not isinstance(c, dict):
            errors.append(f"{where}: must be an object")
            continue
        name = c.get("name")
        if isinstance(name, str) and name.strip():
            where = f"{name!r}"
        missing, extra = FIELDS - c.keys(), c.keys() - FIELDS
        if missing:
            errors.append(f"{where}: missing {', '.join(sorted(missing))}")
        if extra:
            errors.append(f"{where}: unknown field {', '.join(sorted(extra))}")
        if not (isinstance(name, str) and name == name.strip() and 0 < len(name) <= 60):
            errors.append(f"{where}: name must be 1 to 60 characters, without spaces at either end")
        elif name.lower() in names:
            errors.append(f"{where}: listed twice (also entry {names[name.lower()]})")
        else:
            names[name.lower()] = i
        if c.get("kind") not in KINDS:
            errors.append(f"{where}: kind must be software, suite or agency")
        ds = c.get("domains")
        if not (isinstance(ds, list) and ds):
            errors.append(f"{where}: domains must be a list with the homepage's domain first")
        else:
            for d in ds:
                if not (isinstance(d, str) and DOMAIN.match(d)):
                    errors.append(f"{where}: {d!r} is not a bare lowercase domain (no https://, www. or path)")
                elif d in domains:
                    errors.append(f"{where}: domain {d} already belongs to {domains[d]!r}")
                else:
                    domains[d] = name
        al = c.get("aliases")
        if not (isinstance(al, list) and all(isinstance(a, str) and a.strip() == a and a for a in al)):
            errors.append(f"{where}: aliases must be a list of names (it can be empty)")
        elif len({a.lower() for a in al}) != len(al) or (isinstance(name, str) and name.lower() in {a.lower() for a in al}):
            errors.append(f"{where}: aliases repeat each other or the name")
        says = c.get("says")
        if not (isinstance(says, str) and 0 < len(says.strip()) <= 300):
            errors.append(f"{where}: says must be the homepage's description, 1 to 300 characters")
    for i, c in enumerate(companies, 1):
        if isinstance(c, dict) and isinstance(c.get("aliases"), list):
            for a in c["aliases"]:
                if isinstance(a, str) and a.lower() in names and names[a.lower()] != i:
                    errors.append(f"{c.get('name')!r}: alias {a!r} is another company's name")
    order = [c["name"].lower() for c in companies if isinstance(c, dict) and isinstance(c.get("name"), str)]
    for a, b in zip(order, order[1:]):
        if b < a:
            errors.append(f"keep the list in alphabetical order by name: {b!r} goes before {a!r}")
            break
    return errors


def main():
    arg = sys.argv[1] if len(sys.argv) > 1 else str(pathlib.Path(__file__).with_name("companies.json"))
    try:
        companies = json.load(sys.stdin if arg == "-" else open(arg, encoding="utf-8"))
    except (OSError, ValueError) as e:
        errors = [f"not valid JSON: {e}"]
    else:
        errors = check(companies)
    gh = os.environ.get("GITHUB_ACTIONS") == "true"
    for e in errors:
        print(f"::error file=board/companies.json::{e}" if gh else e)
    if errors:
        sys.exit(1)
    print(f"{len(companies)} companies, all fine")


if __name__ == "__main__":
    main()
