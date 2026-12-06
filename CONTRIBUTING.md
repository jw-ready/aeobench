# Add a company

aeobench tracks companies that sell answer engine optimization (AEO, also called GEO or
AI search optimization) in one of three ways:

- `software`: a product built for AEO.
- `suite`: an AEO feature inside a bigger SEO or marketing platform.
- `agency`: a team you hire to do it.

To add one, open a pull request that adds it to
[`board/companies.json`](board/companies.json). The quickest way is to
[edit the file on GitHub](https://github.com/jw-ready/aeobench/edit/main/board/companies.json):
GitHub makes the fork and the pull request for you.

Add one entry, in alphabetical order by name:

```json
{
  "name": "Example AI",
  "kind": "software",
  "domains": ["example.ai"],
  "aliases": ["Example"],
  "says": "Example AI tracks how ChatGPT, Gemini and Perplexity talk about your brand."
}
```

- `name`: as AI answers write it.
- `kind`: `software`, `suite` or `agency`.
- `domains`: the company's own sites, without `https://` or `www.`, homepage first. A link
  to any of them counts as a citation.
- `aliases`: other names answers use for it, such as a product name. Leave out common
  words, which match the wrong thing.
- `says`: the description on its homepage (its meta description is fine), up to 300
  characters.

## Rules

- The company's own site must say it sells AEO.
- One company per pull request.
- If you work for the company, say so in the pull request. That's fine.
- A check runs on every pull request. Fix what it reports.

## After it merges

Within 15 minutes the board's server takes the new list. Elmo then judges every answer from
the last 28 days again for the new company, so it shows up with full results at the next
hourly update of [aeobench.ai](https://aeobench.ai).

Adding a company changes nothing about the questions or the answers: it is ranked only by
what the engines already say.

## Anything else

To change the questions or the method, or to remove a company, open an issue.
