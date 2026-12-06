// aeobench's renderer: the build runs it to write index.html, and the page runs it
// again when a reader changes a filter, so both always show the same thing.

export const defaults = () => ({
  qs: "all",
  kind: "",
  sort: "all",
  desc: true,
  heat: true,
  more: false,
  picks: ["all", "cited"],
  open: [],
  allCompanies: false,
  compare: [],
});

const TABLE_ROWS = 25;
const CARD_ROWS = 10;
const COMBINED_ROWS = 15;
const COMPANY_ROWS = 30;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pct = (v) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const fmt = (m, v) => (v == null ? "–" : m.kind === "pct" ? pct(v) : v.toFixed(1));
const arrow = (m) => (m.dir === "up" ? "↑" : "↓");
const square = (c) => `<span class="sq" style="background:${esc(c.color)}"></span>`;
const site = (c) => `https://${c.domains[0] || ""}`;

export function rows(data, state, { ignoreKind = false } = {}) {
  const res = data.results[state.qs];
  return data.companies
    .filter((c) => ignoreKind || !state.kind || c.kind === state.kind)
    .map((c) => ({ ...c, ...res[c.name] }));
}

function eligible(m, r) {
  return r[m.key] != null && r.mentions >= (m.min_mentions || 1);
}

export function best(m, list) {
  const vals = list.filter((r) => eligible(m, r)).map((r) => r[m.key]);
  if (!vals.length) return null;
  const b = m.dir === "up" ? Math.max(...vals) : Math.min(...vals);
  return m.dir === "up" && b <= 0 ? null : b;
}

function ratio(m, r, b) {
  if (b == null || !eligible(m, r)) return null;
  return m.dir === "up" ? r[m.key] / b : r[m.key] > 0 ? b / r[m.key] : null;
}

function sortRows(list, data, state) {
  const m = data.metrics.find((x) => x.key === state.sort);
  if (!m) return [...list].sort((a, b) => a.name.localeCompare(b.name) * (state.desc ? -1 : 1));
  const sign = state.desc ? -1 : 1;
  return [...list].sort((a, b) => {
    const ea = eligible(m, a), eb = eligible(m, b);
    if (ea !== eb) return ea ? -1 : 1;
    if (!ea) return (b.all ?? 0) - (a.all ?? 0) || a.name.localeCompare(b.name);
    return sign * (a[m.key] - b[m.key]) || (b.all ?? 0) - (a.all ?? 0) || a.name.localeCompare(b.name);
  });
}

function setLabel(data, state) {
  const qs = data.question_sets.find((q) => q.key === state.qs);
  const kind = state.kind ? data.kinds[state.kind].plural : "All types";
  return `${qs.key === "all" ? "All questions" : `${qs.label} questions`} · ${kind}`;
}

export function renderTabs(data, state) {
  const all = rows(data, state, { ignoreKind: true });
  const qs = data.question_sets
    .map((q) => `<button type="button" class="tab" data-qs="${q.key}" aria-pressed="${q.key === state.qs}">${esc(q.key === "all" ? q.label : `${q.label} questions`)} <span class="n">${q.count}</span></button>`)
    .join("");
  const kinds = [["", "All types", all.length], ...Object.entries(data.kinds).map(([k, v]) => [k, v.plural, all.filter((c) => c.kind === k).length])]
    .map(([k, label, n]) => `<button type="button" class="tab" data-kind="${k}" aria-pressed="${k === state.kind}">${esc(label)} <span class="n">${n}</span></button>`)
    .join("");
  return `<div class="tabs" role="group" aria-label="Questions">${qs}</div><div class="tabs" role="group" aria-label="Type">${kinds}</div>`;
}

export function renderTable(data, state) {
  const list = sortRows(rows(data, state), data, state);
  const bests = Object.fromEntries(data.metrics.map((m) => [m.key, best(m, list)]));
  const shown = state.more ? list : list.slice(0, TABLE_ROWS);
  const head = data.metrics
    .map((m) => {
      const sorted = state.sort === m.key ? ` aria-sort="${state.desc ? "descending" : "ascending"}"` : "";
      const title = m.min_mentions ? ` title="Ranked only for companies named in at least ${m.min_mentions} answers"` : "";
      return `<th scope="col" class="num${m.key === "all" ? " all" : ""}" data-sort="${m.key}" tabindex="0"${sorted}${title}>${esc(m.label)}<span class="dir">${arrow(m)}</span></th>`;
    })
    .join("");
  const body = shown
    .map((r, i) => {
      const cells = data.metrics
        .map((m) => {
          const v = r[m.key];
          const ok = eligible(m, r);
          const b = bests[m.key];
          const isBest = ok && b != null && v === b;
          const q = ratio(m, r, b);
          const heat = state.heat && q != null ? ` style="--r:${Math.max(0, Math.min(1, (q - 0.25) / 0.75)).toFixed(3)}"` : "";
          const cls = ["num", m.key === "all" ? "all" : "", heat ? "heat" : "", isBest ? "best" : "", !ok && v != null ? "few" : ""].filter(Boolean).join(" ");
          return `<td class="${cls}"${heat}>${isBest ? '<span class="star" aria-label="Best">★</span>' : ""}${fmt(m, v)}</td>`;
        })
        .join("");
      return `<tr><td class="rank">${r.mentions ? i + 1 : ""}</td><th scope="row" class="co">${square(r)}<a href="${esc(site(r))}" rel="nofollow noopener">${esc(r.name)}</a><span class="kind" title="${esc(data.kinds[r.kind].meaning)}">${esc(data.kinds[r.kind].label)}</span></th>${cells}</tr>`;
    })
    .join("");
  const more = list.length > TABLE_ROWS
    ? `<button type="button" class="more" data-act="more">${state.more ? "Show fewer" : `Show ${list.length - TABLE_ROWS} more`}</button>`
    : "";
  return `<div class="scroll"><table class="board${state.heat ? "" : " plain"}"><thead><tr><th scope="col" class="rank">#</th><th scope="col" class="co" data-sort="name" tabindex="0"${state.sort === "name" ? ` aria-sort="${state.desc ? "descending" : "ascending"}"` : ""}>Company</th>${head}</tr></thead><tbody>${body}</tbody></table></div>${more}`;
}

function niceMax(v) {
  if (v <= 0) return 0.1;
  const steps = [0.05, 0.1, 0.2, 0.25, 0.4, 0.5, 0.6, 0.8, 1];
  return steps.find((s) => s >= v * 1.06) ?? 1;
}

export function renderChart(data, state) {
  const list = rows(data, state).filter((r) => (r.all ?? 0) > 0 || (r.cited ?? 0) > 0);
  const W = 1140, H = 500, L = 56, R = 24, T = 16, B = 52;
  const xmax = niceMax(Math.max(0.01, ...list.map((r) => r.all ?? 0)));
  const ymax = niceMax(Math.max(0.01, ...list.map((r) => r.cited ?? 0)));
  const X = (v) => L + (v / xmax) * (W - L - R);
  const Y = (v) => H - B - (v / ymax) * (H - T - B);
  const ticks = (max) => Array.from({ length: 5 }, (_, i) => (max * i) / 4);
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Share of answers that name each company against share that cite its site">`;
  for (const t of ticks(xmax)) svg += `<line class="grid" x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H - B}"/><text class="tick" x="${X(t)}" y="${H - B + 18}" text-anchor="middle">${Math.round(t * 100)}%</text>`;
  for (const t of ticks(ymax)) svg += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text class="tick" x="${L - 8}" y="${Y(t) + 4}" text-anchor="end">${Math.round(t * 100)}%</text>`;
  svg += `<text class="axis" x="${(L + W - R) / 2}" y="${H - 10}" text-anchor="middle">Named · share of answers that name it</text>`;
  svg += `<text class="axis" x="14" y="${(T + H - B) / 2}" text-anchor="middle" transform="rotate(-90 14 ${(T + H - B) / 2})">Cited · answers linking to its site</text>`;
  const order = [...list].sort((a, b) => (b.all + 2 * b.cited) - (a.all + 2 * a.cited));
  const boxes = [];
  const overlaps = (b) => b.x < L || b.x + b.w > W - R || b.y < T || b.y + b.h > H - B || boxes.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
  for (const r of order) boxes.push({ x: X(r.all) - 6, y: Y(r.cited) - 6, w: 12, h: 12 });
  let dots = "", labels = "";
  for (const r of [...order].reverse()) {
    const x = X(r.all), y = Y(r.cited);
    const shape = r.kind === "agency"
      ? `<path d="M${x} ${y - 6}L${x + 6} ${y}L${x} ${y + 6}L${x - 6} ${y}Z" fill="${esc(r.color)}"/>`
      : r.kind === "suite"
        ? `<circle cx="${x}" cy="${y}" r="5" fill="var(--bg)" stroke="${esc(r.color)}" stroke-width="2.2"/>`
        : `<circle cx="${x}" cy="${y}" r="5.5" fill="${esc(r.color)}"/>`;
    dots += `<g><title>${esc(r.name)}: named ${pct(r.all)}, cited ${pct(r.cited)}</title>${shape}</g>`;
  }
  for (const r of order.slice(0, 40)) {
    const x = X(r.all), y = Y(r.cited), w = r.name.length * 7 + 4, h = 15;
    const tries = [[x + 9, y - h / 2, "start"], [x - 9 - w, y - h / 2, "end"], [x - w / 2, y - 9 - h, "middle"], [x - w / 2, y + 9, "middle"]];
    for (const [bx, by, anchor] of tries) {
      const b = { x: bx, y: by, w, h };
      if (overlaps(b)) continue;
      boxes.push(b);
      const tx = anchor === "start" ? bx : anchor === "end" ? bx + w : bx + w / 2;
      labels += `<text class="lbl" x="${tx}" y="${by + 11.5}" text-anchor="${anchor}">${esc(r.name)}</text>`;
      break;
    }
  }
  return svg + dots + labels + "</svg>";
}

function cardMetrics(data) {
  return data.metrics.filter((m) => m.kind === "pct" && !m.min_mentions);
}

function card(data, state, m, list) {
  const named = list.filter((r) => (r[m.key] ?? 0) > 0).sort((a, b) => b[m.key] - a[m.key] || a.name.localeCompare(b.name));
  const open = state.open.includes(m.key);
  const shown = open ? named : named.slice(0, CARD_ROWS);
  const scale = Math.max(0.01, ...named.map((r) => r[m.key + "_hi"] ?? r[m.key]));
  const top = named.length ? named[0][m.key] : null;
  const body = shown
    .map((r) => {
      const v = r[m.key], lo = r[m.key + "_lo"], hi = r[m.key + "_hi"];
      const win = v === top;
      const whisker = lo != null && hi != null
        ? `<span class="ci" style="left:${(lo / scale) * 100}%;width:${((hi - lo) / scale) * 100}%"></span>` : "";
      const pm = lo != null && hi != null ? `±${Math.round(((hi - lo) / 2) * 100)}` : "";
      return `<li class="${win ? "win" : ""}">${square(r)}<span class="name">${esc(r.name)}</span><span class="track"><span class="bar" style="width:${(v / scale) * 100}%;background:${esc(r.color)}"></span>${whisker}</span><span class="val">${win ? '<span class="star" aria-label="Best">★</span>' : ""}${pct(v)}</span><span class="pm">${pm}</span></li>`;
    })
    .join("");
  const more = named.length > CARD_ROWS
    ? `<button type="button" class="more" data-act="card" data-key="${m.key}">${open ? "Show fewer" : `Show ${named.length - CARD_ROWS} more`}</button>` : "";
  const empty = named.length ? "" : `<p class="note">No company in this view is named on ${esc(m.label)}.</p>`;
  return `<div class="card"><h3>${esc(m.label)} <span class="dir">${arrow(m)}</span></h3><ol class="lb">${body}</ol>${empty}${more}</div>`;
}

export function renderCards(data, state) {
  const list = rows(data, state);
  return cardMetrics(data).map((m) => card(data, state, m, list)).join("");
}

export function renderCombined(data, state) {
  const list = rows(data, state).filter((r) => r.mentions > 0);
  const picks = data.metrics.filter((m) => state.picks.includes(m.key));
  const bests = Object.fromEntries(picks.map((m) => [m.key, best(m, list)]));
  const scored = [], unranked = [];
  for (const r of list) {
    const parts = picks.map((m) => ratio(m, r, bests[m.key]));
    if (!picks.length) continue;
    if (parts.some((p) => p == null)) unranked.push(r.name);
    else scored.push({ r, score: (parts.reduce((a, b) => a + b, 0) / parts.length) * 100 });
  }
  scored.sort((a, b) => b.score - a.score || a.r.name.localeCompare(b.r.name));
  const open = state.open.includes("combined");
  const shown = open ? scored : scored.slice(0, COMBINED_ROWS);
  const top = scored.length ? scored[0].score : null;
  const pills = data.metrics
    .map((m) => `<button type="button" class="pick" data-pick="${m.key}" aria-pressed="${state.picks.includes(m.key)}">${esc(m.label)}</button>`)
    .join("");
  const heads = picks.map((m) => `<span class="col">${esc(m.label)} ${arrow(m)}</span>`).join("");
  const body = shown
    .map(({ r, score }) => {
      const win = score === top;
      const vals = picks.map((m) => `<span class="col${r[m.key] === bests[m.key] ? " b" : ""}">${fmt(m, r[m.key])}</span>`).join("");
      return `<li class="${win ? "win" : ""}">${square(r)}<span class="name">${esc(r.name)}</span><span class="track"><span class="bar" style="width:${score}%;background:${esc(r.color)}"></span></span><span class="val">${win ? '<span class="star" aria-label="Best">★</span>' : ""}${Math.round(score)}</span>${vals}</li>`;
    })
    .join("");
  const more = scored.length > COMBINED_ROWS
    ? `<button type="button" class="more" data-act="card" data-key="combined">${open ? "Show fewer" : `Show ${scored.length - COMBINED_ROWS} more`}</button>` : "";
  const skipped = unranked.length && picks.length
    ? `<p class="note">${unranked.length} companies named in fewer than ${data.min_mentions} answers are not ranked.</p>` : "";
  const none = picks.length ? "" : `<p class="note">Pick at least one metric.</p>`;
  return `<h3>Leaderboard</h3><p class="note">100 means best on every metric picked.</p><div class="picks">${pills}</div><div class="lb-head" style="--cols:${picks.length}"><span></span><span>Company</span><span></span><span class="val">Score</span>${heads}</div><ol class="lb combined" style="--cols:${picks.length}">${body}</ol>${none}${more}${skipped}`;
}

function multiple(m, a, b) {
  if (a == null || b == null || a === 0 || b === 0) return "";
  const better = m.dir === "up" ? b > a : b < a;
  const x = m.dir === "up" ? (better ? b / a : a / b) : better ? a / b : b / a;
  if (x < 1.05) return "about the same";
  return `${x >= 10 ? Math.round(x) : x.toFixed(1)}× ${better ? "better" : "worse"}`;
}

export function renderCompare(data, state) {
  const all = rows(data, state, { ignoreKind: true });
  const byName = Object.fromEntries(all.map((r) => [r.name, r]));
  const ranked = [...all].sort((a, b) => (b.all ?? 0) - (a.all ?? 0));
  let picks = state.compare.filter((n) => byName[n]);
  if (picks.length < 2) picks = [picks[0] ?? ranked[0].name, ranked.find((r) => r.name !== (picks[0] ?? ranked[0].name)).name];
  const names = [...all].sort((a, b) => a.name.localeCompare(b.name)).map((r) => r.name);
  const select = (i, value, placeholder) =>
    `<select data-cmp="${i}" aria-label="Company ${i + 1}">${placeholder ? `<option value="">${placeholder}</option>` : ""}${names.map((n) => `<option${n === value ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
  const chosen = picks.slice(0, 3).map((n) => byName[n]);
  const [a, b] = chosen;
  const engines = data.metrics.filter((m) => m.engine);
  const wins = engines.filter((m) => (b[m.key] ?? 0) > (a[m.key] ?? 0)).length;
  const losses = engines.filter((m) => (b[m.key] ?? 0) < (a[m.key] ?? 0)).length;
  const summary = `${esc(b.name)} is named more often than ${esc(a.name)} on ${wins} of ${engines.length} engines, less often on ${losses}.`;
  const metricRows = data.metrics
    .map((m) => {
      const vals = chosen.map((r) => r[m.key]);
      const ok = chosen.map((r) => eligible(m, r));
      const pool = vals.filter((v, i) => ok[i] && v != null);
      const top = pool.length ? (m.dir === "up" ? Math.max(...pool) : Math.min(...pool)) : null;
      const cells = chosen
        .map((r, i) => {
          const v = vals[i];
          const isTop = ok[i] && v != null && v === top && (m.dir === "down" || v > 0);
          const mult = i > 0 && ok[0] && ok[i] ? multiple(m, vals[0], v) : "";
          return `<td class="num${isTop ? " b" : ""}">${fmt(m, v)}${mult ? `<span class="mult">${mult}</span>` : ""}</td>`;
        })
        .join("");
      return `<tr><th scope="row">${esc(m.label)} <span class="dir">${arrow(m)}</span></th>${cells}</tr>`;
    })
    .join("");
  const headCells = chosen.map((r) => `<th scope="col" class="num">${square(r)}${esc(r.name)}<span class="kind">${esc(data.kinds[r.kind].label)}</span></th>`).join("");
  return `<div class="cmp-picks">${select(0, picks[0])}<span class="vs">vs</span>${select(1, picks[1])}${select(2, picks[2] ?? "", "Add a third company")}</div><p class="summary">${summary}</p><p class="note">Multiples compare with ${esc(a.name)}.</p><div class="scroll"><table class="cmp"><thead><tr><th scope="col">Metric</th>${headCells}</tr></thead><tbody>${metricRows}</tbody></table></div>`;
}

export function renderCompanies(data, state) {
  const res = data.results.all;
  const list = [...data.companies].sort((a, b) => a.name.localeCompare(b.name));
  const shown = state.allCompanies ? list : list.slice(0, COMPANY_ROWS);
  const body = shown
    .map((c) => {
      const r = res[c.name];
      return `<tr><th scope="row">${square(c)}<a href="${esc(site(c))}" rel="nofollow noopener">${esc(c.name)}</a><span class="dom">${esc(c.domains[0] || "")}</span></th><td>${esc(data.kinds[c.kind].label)}</td><td class="says">${esc(c.says)}</td><td class="num">${r.mentions}</td><td class="num">${r.engines_named} of ${data.engines.length}</td></tr>`;
    })
    .join("");
  const more = list.length > COMPANY_ROWS
    ? `<button type="button" class="more" data-act="companies">${state.allCompanies ? "Show fewer" : `Show ${list.length - COMPANY_ROWS} more`}</button>` : "";
  return `<div class="scroll"><table class="companies"><thead><tr><th scope="col">Company</th><th scope="col">Type</th><th scope="col">From its homepage</th><th scope="col" class="num">Answers naming it</th><th scope="col" class="num">Engines</th></tr></thead><tbody>${body}</tbody></table></div>${more}`;
}

export function renderStats(data) {
  const byName = Object.fromEntries(data.companies.map((c) => [c.name, c]));
  return data.stats
    .map((s) => {
      const num = s.value.replace("%", "");
      return `<div class="stat"><div class="label">${esc(s.label)}</div><div class="value">${esc(num)}<span class="unit">%</span></div><div class="who">${square(byName[s.winner] || { color: "#999" })}${esc(s.winner)}</div>${s.note ? `<div class="note">${esc(s.note)}</div>` : ""}</div>`;
    })
    .join("");
}

export function renderFaq(data) {
  return data.faq.map((f) => `<div class="qa"><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join("");
}

export function renderQuestions(data) {
  const sets = data.question_sets.filter((q) => q.key !== "all");
  return sets
    .map((s) => `<div><h3>${esc(s.label)} questions <span class="n">${s.count}</span></h3><ol>${data.questions.filter((q) => q.set === s.key).map((q) => `<li>${esc(q.question)}</li>`).join("")}</ol></div>`)
    .join("");
}

export const parts = {
  tabs: renderTabs,
  table: renderTable,
  chart: renderChart,
  combined: renderCombined,
  cards: renderCards,
  compare: renderCompare,
  "companies-table": renderCompanies,
};

const filterLabels = ["benchmarks-for", "chart-for", "boards-for"];

export function filterText(data, state) {
  return setLabel(data, state);
}

export function hydrate(data) {
  const state = defaults();
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get("compare")) state.compare = hash.get("compare").split(",").map(decodeURIComponent);
  const draw = (...ids) => {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = parts[id](data, state);
    }
    for (const id of filterLabels) {
      const el = document.getElementById(id);
      if (el) el.textContent = setLabel(data, state);
    }
  };
  const views = ["tabs", "table", "chart", "combined", "cards"];
  if (state.compare.length) draw("compare");
  const toggle = (list, key) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  document.addEventListener("click", (e) => {
    const t = e.target.closest("button, th[data-sort]");
    if (!t) return;
    if (t.dataset.qs !== undefined) { state.qs = t.dataset.qs; draw(...views, "compare"); }
    else if (t.dataset.kind !== undefined) { state.kind = t.dataset.kind; draw(...views); }
    else if (t.dataset.sort) {
      const m = data.metrics.find((x) => x.key === t.dataset.sort);
      if (state.sort === t.dataset.sort) state.desc = !state.desc;
      else { state.sort = t.dataset.sort; state.desc = m ? m.dir === "up" : false; }
      draw("table");
    } else if (t.dataset.act === "more") { state.more = !state.more; draw("table"); }
    else if (t.dataset.act === "card") { state.open = toggle(state.open, t.dataset.key); draw(t.dataset.key === "combined" ? "combined" : "cards"); }
    else if (t.dataset.act === "companies") { state.allCompanies = !state.allCompanies; draw("companies-table"); }
    else if (t.dataset.pick) { state.picks = toggle(state.picks, t.dataset.pick); draw("combined"); }
  });
  document.addEventListener("keydown", (e) => {
    const th = e.target.closest?.("th[data-sort]");
    if (th && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); th.click(); }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "heat") { state.heat = e.target.checked; draw("table"); return; }
    const sel = e.target.closest("select[data-cmp]");
    if (!sel) return;
    const current = [...document.querySelectorAll("select[data-cmp]")].map((s) => s.value).filter(Boolean);
    state.compare = [...new Set(current)];
    history.replaceState(null, "", `#compare=${state.compare.map(encodeURIComponent).join(",")}`);
    draw("compare");
  });
  const links = [...document.querySelectorAll(".section-nav a")];
  const spy = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      for (const a of links) a.toggleAttribute("aria-current", a.getAttribute("href") === `#${en.target.id}`);
    }
  }, { rootMargin: "-45% 0px -50% 0px" });
  for (const a of links) { const s = document.querySelector(a.getAttribute("href")); if (s) spy.observe(s); }
}
