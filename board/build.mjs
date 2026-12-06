// Renders site/index.html from site/data.json with app.js, the same code the page
// runs in the browser, so the first view is complete without scripts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as app from "./app.js";

const board = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(board, "..", "site");
const data = JSON.parse(fs.readFileSync(path.join(site, "data.json"), "utf8"));
const state = app.defaults();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const kinds = Object.fromEntries(Object.keys(data.kinds).map((k) => [k, data.companies.filter((c) => c.kind === k).length]));
const ld = [
  {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "aeobench: AEO company benchmarks",
    description: `How often ChatGPT, Google AI Mode, Google AI Overviews, Gemini, Bing Copilot and Claude name each of ${data.companies.length} companies that sell answer engine optimization, from ${data.answers} answers to ${data.questions.length} buyer questions.`,
    url: "https://aeobench.ai/",
    dateModified: data.latest_answer,
    creator: { "@type": "Person", name: "@jackattaxe", url: "https://x.com/jackattaxe" },
    distribution: [
      { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: "https://aeobench.ai/data.json" },
      { "@type": "DataDownload", encodingFormat: "application/jsonl", contentUrl: "https://aeobench.ai/answers.jsonl" },
      { "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: "https://aeobench.ai/mentions.csv" },
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: data.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  },
];

const values = {
  VERSION: data.version,
  COMPANIES: String(data.companies.length),
  TOOLS: String(kinds.software),
  ADDONS: String(kinds.suite),
  AGENCIES: String(kinds.agency),
  QUESTIONS: String(data.questions.length),
  ANSWERS: data.answers.toLocaleString("en-US"),
  ROUNDS: String(data.rounds),
  ROUND_WORD: data.rounds === 1 ? "round" : "rounds",
  UPDATED: data.updated_text,
  UPDATED_ISO: data.latest_answer,
  METRIC_COUNT: String(data.metrics.length),
  MIN_MENTIONS: String(data.min_mentions),
  AIO_NOTE: data.ai_overviews.shown < data.ai_overviews.searched
    ? ` AI Overviews appeared on ${data.ai_overviews.shown} of ${data.ai_overviews.searched} searches; that column counts only those.`
    : "",
  FILTER: esc(app.filterText(data, state)),
  STATS: app.renderStats(data),
  TABS: app.renderTabs(data, state),
  TABLE: app.renderTable(data, state),
  CHART: app.renderChart(data, state),
  COMBINED: app.renderCombined(data, state),
  CARDS: app.renderCards(data, state),
  COMPARE: app.renderCompare(data, state),
  COMPANY_TABLE: app.renderCompanies(data, state),
  FAQ: app.renderFaq(data),
  QUESTION_LIST: app.renderQuestions(data),
  JSONLD: JSON.stringify(ld).replace(/</g, "\\u003c"),
};

let page = fs.readFileSync(path.join(board, "index.template.html"), "utf8");
page = page.replace(/\{\{([A-Z_]+)\}\}/g, (all, key) => {
  if (!(key in values)) throw new Error(`template names {{${key}}}, which the build doesn't fill`);
  return values[key];
});

const write = (name, text) => {
  const tmp = path.join(site, `.tmp-${name}`);
  fs.writeFileSync(tmp, text, { mode: 0o644 });
  fs.renameSync(tmp, path.join(site, name));
};
write("app.js", fs.readFileSync(path.join(board, "app.js"), "utf8"));
fs.copyFileSync(path.join(board, "og.png"), path.join(site, "og.png"));
write("index.html", page);
