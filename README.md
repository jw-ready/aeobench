# aeobench

How often AI engines recommend each company that sells answer engine optimization (AEO).
The results are at **[aeobench.ai](https://aeobench.ai)**.

To add a company, open a pull request: [CONTRIBUTING.md](CONTRIBUTING.md) says how.

## Method

**Questions.** 40 questions a buyer of AEO might ask, none naming a company
([`board/prompts.json`](board/prompts.json)). Each is tagged `software`, `agency` or
`either`, which are the board's question filters.

**Engines.** Each question goes to six engines every Sunday at 14:00 UTC:

| Engine | How the answer is collected |
|---|---|
| ChatGPT, Gemini, Google AI Mode, Google AI Overviews, Bing Copilot | The answer a signed-out visitor in the US sees, from Cloro's scrapers |
| Claude | Claude Sonnet 5.5 with web search, from DataForSEO's LLM API |

Every call goes through [treg](https://treg.to). Perplexity is left out: only its API is
available, and that isn't the answer its users see. Google doesn't show an AI Overview for
every search; that column counts only the searches where it did.

**Judging.** Jev 1.13, a judging model from TypeSafe, reads each answer and records, for
every company in [`board/companies.json`](board/companies.json), whether the answer names
it, its position among the companies named, and the tone. Adding a company judges every
stored answer again, so it gets results for the whole window.

**Scores.** The board covers the last 28 days.

- An engine's column: the share of that engine's answers that name the company, with a
  95% Wilson interval (the ± on the leaderboards).
- All engines: the mean of the six engine shares, so each engine counts equally.
- Site cited: the share of answers that link to one of the company's domains.
- Avg. position: 1 means the company was the first one the answer named. Position and tone
  are shown only for companies named in at least 20 answers.

[Elmo](https://github.com/elmohq/elmo) (MIT) collects and judges the answers.
`deploy/elmo-treg.patch` adds a treg provider to it. No company paid to be listed or ranked.

## Data

Each update publishes the raw results with the board:
[data.json](https://aeobench.ai/data.json) (every score),
[answers.jsonl](https://aeobench.ai/answers.jsonl) (every answer and verdict),
[mentions.csv](https://aeobench.ai/mentions.csv) and a
[Markdown report](https://aeobench.ai/report.md).

## Files

| Path | What it is |
|---|---|
| `board/companies.json` | The companies tracked |
| `board/prompts.json` | The questions |
| `board/check_companies.py` | Checks the company list; runs on every pull request |
| `board/sync_companies.py` | Makes Elmo's companies match `companies.json` |
| `board/export.py` | Reads Elmo's database and writes the site to `site/` |
| `board/build.mjs`, `board/app.js`, `board/index.template.html` | Render the page. The browser runs the same `app.js` when a filter changes |
| `deploy/` | Elmo under Docker Compose, its settings and the treg patch |
| `ops/` | systemd units: serve `site/`, rebuild it hourly, start the round every Sunday, take merged companies from GitHub every 15 minutes |

## Run it yourself

You need Docker, Python 3, Node and a [treg](https://treg.to) agent token.

```sh
git clone https://github.com/jw-ready/aeobench && cd aeobench
git clone https://github.com/elmohq/elmo && git -C elmo checkout 8abb697
git -C elmo apply ../deploy/elmo-treg.patch

cd deploy
sed -e "s/__UUID__/$(uuidgen)/" -e "s#__SECRET__#$(openssl rand -hex 32)#" \
    -e "s#__KEY32__#$(openssl rand -base64 32)#" -e "s#__ADMINKEY__#elmo_admin_$(openssl rand -hex 24)#" \
    env.template > .env
```

In `deploy/.env`, set `TREG_URL=https://treg.to` and add `TREG_TOKEN=` with your token. Set
`TYPESAFE_API_KEY` to a TypeSafe key and delete the `TYPESAFE_BASE_URL` line. (aeobench.ai
runs on a [Heaven](https://heaven.dev) Computer, whose integrations add both credentials, so
its `.env` holds neither.) Then start Elmo and create the brand with the questions:

```sh
docker compose up -d --build
KEY=$(grep ^ADMIN_API_KEYS= .env | cut -d= -f2)
python3 -c 'import json; print(json.dumps({"id": "aeobench", "name": "aeobench", "domains": ["aeobench.ai"],
  "aliases": [], "competitors": [], "prompts": [dict(p, enabled=True) for p in json.load(open("../board/prompts.json"))]}))' |
  curl -s -X POST http://127.0.0.1:3000/api/v1/brands -H "Authorization: Bearer $KEY" \
       -H "Content-Type: application/json" --data-binary @-
cd .. && python3 board/sync_companies.py
```

Elmo starts asking the questions straight away. Once answers are judged,
`python3 board/export.py` writes the site to `site/`. The units in `ops/` serve it and keep
it current. A round of 40 questions on six engines costs about $2.70 of treg credit, about
$12 a month at one round a week.

## License

MIT. The fonts in `board/fonts/` are under the SIL Open Font License
([`board/fonts/OFL.txt`](board/fonts/OFL.txt)).
