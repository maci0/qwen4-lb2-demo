import { initThemeToggle } from "./theme.js";

// Marks figures with `"unsourced": true` in site-data.json.
const UNSOURCED_NOTE = "†\u00a0No log or ledger in the repository records this figure.";

// "<sup>†</sup>" for a marked item, else "".
const dagger = (item) => (item?.unsourced ? "<sup>†</sup>" : "");

// The note as a legend entry when any of `items` is marked.
const unsourcedLegend = (items) =>
  items.some((x) => x.unsourced) ? `<span class="chart-legend-item">${UNSOURCED_NOTE}</span>` : "";

const DOMAINS = {
  wt2: { key: "wt2", label: "WikiText-2", shortLabel: "WT2", ppl: "wt2_ppl", kl: "wt2_kl", top1: "wt2_top1" },
  c4: { key: "c4", label: "C4 Web", shortLabel: "C4", ppl: "c4_ppl", kl: "c4_kl", top1: "c4_top1" },
  py: { key: "py", label: "CPython", shortLabel: "CPython", ppl: "py_ppl", kl: "py_kl", top1: "py_top1" },
  val: { key: "val", label: "Val64", shortLabel: "Val64", ppl: "val_ppl", kl: "val_kl", top1: "val_top1" },
};

const state = {
  data: null,
  domain: "wt2",
  sortCol: null,
  sortDir: "asc",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNum(val, decimals = 3) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return "n/a";
  }
  return Number(val).toFixed(decimals);
}

function fmtPct(val, decimals = 2) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return "n/a";
  }
  return `${Number(val).toFixed(decimals)}%`;
}

function initCopyButtons() {
  const buttons = document.querySelectorAll(".copy-btn[data-copy-target]");
  buttons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy-target");
      const codeEl = targetId ? document.getElementById(targetId) : null;
      if (!codeEl) return;
      const text = codeEl.textContent || "";

      let copied = false;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied) {
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          copied = document.execCommand("copy");
          document.body.removeChild(ta);
        } catch {
          copied = false;
        }
      }

      const original = btn.dataset.originalLabel || btn.textContent || "Copy";
      btn.dataset.originalLabel = original;
      btn.textContent = copied ? "Copied" : "Copy failed";
      btn.classList.toggle("copied", copied);
      window.clearTimeout(Number(btn.dataset.copyTimer || 0));
      const timer = window.setTimeout(() => {
        btn.textContent = original;
        btn.classList.remove("copied");
      }, 1800);
      btn.dataset.copyTimer = String(timer);
    });
  });
}

function renderHeroStats(stats) {
  const container = document.getElementById("hero-stats");
  if (!container || !Array.isArray(stats)) return;

  container.innerHTML = stats
    .map(
      (item) => `
      <article class="stat-card">
        <div class="stat-label">${escapeHtml(item.label)}</div>
        <div class="stat-value">${escapeHtml(item.value)}${dagger(item)}</div>
        <div class="stat-detail">${escapeHtml(item.detail)}${item.unsourced || item.detail.includes("†") ? ` ${UNSOURCED_NOTE}` : ""}</div>
      </article>`
    )
    .join("");
}

function computeLogTicks(maxVal) {
  const candidates = [1, 2, 5, 10, 20, 50, 100, 200, 400];
  const upper = Math.max(maxVal * 1.18, 10);
  const ticks = candidates.filter((t) => t <= upper);
  if (ticks[ticks.length - 1] < maxVal) {
    const next = candidates.find((t) => t >= maxVal);
    if (next) ticks.push(next);
  }
  return ticks;
}

function renderPplChart(rows, domainKey) {
  const container = document.getElementById("chart-ppl");
  if (!container || !Array.isArray(rows) || rows.length === 0) return;

  const dom = DOMAINS[domainKey] || DOMAINS.wt2;
  const items = rows.map((r) => ({
    id: r.id,
    label: r.label,
    val: Number(r[dom.ppl]),
  }));

  const teacher = items.find((x) => x.id === "teacher");
  const v4 = items.find((x) => x.id === "v4");
  const v7 = items.find((x) => x.id === "v7");
  const bestStudent = items.find((x) => x.id === "v10-stage1") || items.find((x) => x.id === "v9-stage1");

  const maxVal = Math.max(...items.map((x) => x.val), 10);
  const ticks = computeLogTicks(maxVal);
  const minLog = 0; // log10(1)
  const maxLog = Math.log10(Math.max(ticks[ticks.length - 1], maxVal * 1.25));

  const W = 560;
  const padL = 164;
  const padR = 100;
  const padT = 30;
  const padB = 42;
  const rowH = 38;
  const barH = 22;
  const plotW = W - padL - padR;
  const plotH = items.length * rowH;
  const H = padT + plotH + padB;

  const xOf = (v) => {
    const lv = Math.log10(Math.max(1, v));
    return padL + ((lv - minLog) / (maxLog - minLog)) * plotW;
  };

  const bestId = bestStudent ? bestStudent.id : "v9-stage1";
  const colorOf = (id) => {
    if (id === "teacher") return "var(--accent-cyan)";
    if (id === bestId) return "var(--accent-emerald)";
    if (id === "v9-stage1") return "#34d399";
    if (id.startsWith("v8")) return "var(--accent-amber)";
    if (id === "v7") return "#fb923c";
    return "var(--accent-rose)";
  };

  const gridLines = ticks
    .map((t) => {
      const x = xOf(t).toFixed(1);
      return `
        <line x1="${x}" y1="${padT - 4}" x2="${x}" y2="${padT + plotH + 4}" stroke="var(--border-hairline)" stroke-width="1"/>
        <text x="${x}" y="${padT + plotH + 19}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">${t}</text>`;
    })
    .join("");

  const teacherRefLine =
    teacher && Number.isFinite(teacher.val)
      ? `<line x1="${xOf(teacher.val).toFixed(1)}" y1="${padT - 8}" x2="${xOf(teacher.val).toFixed(1)}" y2="${padT + plotH + 4}" stroke="var(--accent-cyan)" stroke-width="1.3" stroke-dasharray="4 3" opacity="0.85"/>`
      : "";

  const bars = items
    .map((item, idx) => {
      const y = padT + idx * rowH + (rowH - barH) / 2;
      const xEnd = xOf(item.val);
      const bw = Math.max(4, xEnd - padL);
      const fill = colorOf(item.id);
      const isHighlight = item.id === "teacher" || item.id === bestId;
      let badge = "";
      if (item.id === bestId && v4 && v4.val > 0) {
        const dropV4 = ((1 - item.val / v4.val) * 100).toFixed(1);
        badge = ` (-${dropV4}% vs v4)`;
      } else if (item.id === "teacher") {
        badge = " (ref)";
      }
      const shortName = item.label.replace(" (Layerwise PTQ)", "").replace(" (Refined PTQ)", "");
      return `
        <g>
          <title>${escapeHtml(item.label)}: ${fmtNum(item.val, 3)} PPL on ${escapeHtml(dom.label)}</title>
          <text x="${padL - 10}" y="${(y + barH / 2 + 4).toFixed(1)}" text-anchor="end" font-size="11" font-weight="${isHighlight ? "700" : "500"}" fill="${isHighlight ? "var(--text-primary)" : "var(--text-secondary)"}">${escapeHtml(shortName)}</text>
          <rect x="${padL}" y="${y.toFixed(1)}" width="${plotW}" height="${barH}" rx="4" fill="var(--bg-code)" opacity="0.7"/>
          <rect x="${padL}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="4" fill="${fill}" opacity="${isHighlight ? "0.95" : "0.78"}" style="transition: width 320ms cubic-bezier(0.22, 1, 0.36, 1)"/>
          <text x="${(xEnd + 7).toFixed(1)}" y="${(y + barH / 2 + 4).toFixed(1)}" font-size="11" font-weight="${isHighlight ? "700" : "600"}" fill="${isHighlight ? fill : "var(--text-primary)"}">${fmtNum(item.val, 3)}${escapeHtml(badge)}</text>
        </g>`;
    })
    .join("");

  let summaryNote = "";
  if (bestStudent && v4 && v7) {
    const redV4 = ((1 - bestStudent.val / v4.val) * 100).toFixed(1);
    const redV7 = ((1 - bestStudent.val / v7.val) * 100).toFixed(1);
    summaryNote = `${bestStudent.id} on ${dom.label}: -${redV4}% PPL vs v4, -${redV7}% vs v7`;
  }

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Log10 perplexity bar chart for ${escapeHtml(dom.label)}">
      <text x="${padL}" y="16" font-size="11" font-weight="600" fill="var(--text-secondary)">${escapeHtml(dom.label)} Perplexity (log10 scale, lower is better)</text>
      ${gridLines}
      ${teacherRefLine}
      ${bars}
      <text x="${padL + plotW / 2}" y="${H - 4}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">Perplexity (log10 axis)</text>
    </svg>
    <div class="chart-legend">
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-cyan)"></span>BF16 Teacher (ref)</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-emerald)"></span>${escapeHtml(bestStudent ? bestStudent.label : "v10-stage1")}</span>
      ${summaryNote ? `<span class="chart-legend-item" style="margin-left:auto;color:var(--accent-emerald)">${escapeHtml(summaryNote)}</span>` : ""}
      ${unsourcedLegend(rows)}
    </div>`;
}

function renderKlChart(rows, domainKey) {
  const container = document.getElementById("chart-kl");
  if (!container || !Array.isArray(rows) || rows.length === 0) return;

  const dom = DOMAINS[domainKey] || DOMAINS.wt2;
  const students = rows
    .filter((r) => r.id !== "teacher")
    .map((r) => ({
      id: r.id,
      short:
        r.id === "v4"
          ? "v4 PTQ"
          : r.id === "v7"
          ? "v7 PTQ"
          : r.id === "v8-s2-35_40"
          ? "v8 (1M)"
          : r.id === "v9-stage1"
          ? "v9 (4M)"
          : "v10 (10.5M)",
      label: r.label,
      kl: r[dom.kl] === null || r[dom.kl] === undefined ? null : Number(r[dom.kl]),
      top1: r[dom.top1] === null || r[dom.top1] === undefined ? null : Number(r[dom.top1]),
    }));

  const W = 560;
  const H = 262;
  const padL = 52;
  const padR = 52;
  const padT = 36;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const klVals = students.map((s) => s.kl).filter((v) => v !== null);
  const rawMaxKl = Math.max(...klVals, 1.0);
  const maxKl = rawMaxKl <= 2 ? 2.0 : rawMaxKl <= 3.5 ? 4.0 : Math.ceil(rawMaxKl);
  const klTicks = [0, 0.25, 0.5, 0.75, 1.0].map((f) => f * maxKl);

  const yKl = (v) => padT + plotH - (v / maxKl) * plotH;
  const yPct = (v) => padT + plotH - (v / 100) * plotH;
  const slotW = plotW / students.length;
  const barW = Math.min(46, slotW * 0.42);

  const grid = klTicks
    .map((t, i) => {
      const y = yKl(t).toFixed(1);
      const pctTick = i * 25;
      return `
        <line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="var(--border-hairline)" stroke-width="1"/>
        <text x="${padL - 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--text-muted)">${t.toFixed(1)}</text>
        <text x="${padL + plotW + 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="start" font-size="10" fill="var(--accent-cyan)">${pctTick}%</text>`;
    })
    .join("");

  const klBars = students
    .map((s, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const bx = cx - barW / 2;
      const isBest = s.id === "v10-stage1";
      const fill = isBest ? "var(--accent-emerald)" : s.id === "v9-stage1" ? "#34d399" : s.id.startsWith("v8") ? "var(--accent-amber)" : "var(--accent-rose)";
      const xLabel = `<text x="${cx.toFixed(1)}" y="${H - 22}" text-anchor="middle" font-size="11" font-weight="${isBest ? "700" : "500"}" fill="${isBest ? "var(--text-primary)" : "var(--text-secondary)"}">${escapeHtml(s.short)}</text>`;
      if (s.kl === null) return xLabel;
      const by = yKl(s.kl);
      const bh = Math.max(2, padT + plotH - by);
      return `
        <g>
          <title>${escapeHtml(s.label)} (${escapeHtml(dom.label)}): KL ${fmtNum(s.kl, 4)} nats, Top-1 ${fmtPct(s.top1, 2)}</title>
          <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${fill}" opacity="${isBest ? "0.92" : "0.72"}"/>
          <text x="${cx.toFixed(1)}" y="${(bh >= 22 ? by + 15 : Math.max(padT + 10, by - 5)).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${bh >= 22 ? "#061926" : fill}">${fmtNum(s.kl, 3)}</text>
          ${xLabel}
        </g>`;
    })
    .join("");

  const linePts = students
    .map((s, idx) => {
      if (s.top1 === null) return null;
      return {
        idx,
        x: padL + idx * slotW + slotW / 2,
        y: yPct(s.top1),
        val: s.top1,
        label: s.label,
      };
    })
    .filter(Boolean);

  let polyline = "";
  for (let i = 0; i < linePts.length - 1; i++) {
    const a = linePts[i];
    const b = linePts[i + 1];
    const isGap = b.idx - a.idx > 1;
    polyline += `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="var(--accent-cyan)" stroke-width="2.2" ${isGap ? 'stroke-dasharray="4 3"' : ""}/>`;
  }

  const markers = students
    .map((s, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      if (s.top1 === null) {
        return `<text x="${cx.toFixed(1)}" y="${(padT + 14).toFixed(1)}" text-anchor="middle" font-size="10" fill="var(--text-muted)">top1 n/a</text>`;
      }
      const cy = yPct(s.top1);
      // KL values sit inside their bars, so the agreement label goes above its marker.
      const labelY = cy - 9;
      return `
        <g>
          <title>${escapeHtml(s.label)} Top-1 Agreement: ${fmtPct(s.top1, 2)}</title>
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="var(--bg-surface)" stroke="var(--accent-cyan)" stroke-width="2.3"/>
          <text x="${cx.toFixed(1)}" y="${Math.max(padT + 10, Math.min(padT + plotH - 4, labelY)).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--accent-cyan)">${fmtPct(s.top1, 1)}</text>
        </g>`;
    })
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="KL drift and Top-1 agreement for ${escapeHtml(dom.label)}">
      <text x="${padL}" y="16" font-size="11" font-weight="600" fill="var(--text-secondary)">${escapeHtml(dom.label)}: KL Drift (bars, left) vs Top-1 Agree % (line, right)</text>
      <text x="14" y="${padT + plotH / 2}" text-anchor="middle" font-size="10" fill="var(--text-muted)" transform="rotate(-90 14 ${padT + plotH / 2})">KL (nats)</text>
      <text x="${W - 10}" y="${padT + plotH / 2}" text-anchor="middle" font-size="10" fill="var(--accent-cyan)" transform="rotate(90 ${W - 10} ${padT + plotH / 2})">Top-1 %</text>
      ${grid}
      ${klBars}
      ${polyline}
      ${markers}
    </svg>
    <div class="chart-legend">
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-rose)"></span>PTQ KL Drift</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-amber)"></span>v8 KL Drift</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:#34d399"></span>v9-stage1 KL Drift</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-emerald)"></span>v10-stage1 KL Drift</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-cyan);border-radius:50%"></span>Top-1 Teacher Match (%)</span>
      ${unsourcedLegend(rows)}
    </div>`;
}

function renderQualityTable(rows, domainKey) {
  const table = document.getElementById("quality-table");
  if (!table || !Array.isArray(rows)) return;
  const tbody = table.querySelector("tbody");
  if (!tbody) return;

  const dom = DOMAINS[domainKey] || DOMAINS.wt2;
  const sorted = [...rows];
  if (state.sortCol !== null) {
    const dir = state.sortDir === "desc" ? -1 : 1;
    sorted.sort((a, b) => {
      let va;
      let vb;
      switch (state.sortCol) {
        case 0:
          return dir * a.label.localeCompare(b.label);
        case 1:
          va = a.wt2_ppl;
          vb = b.wt2_ppl;
          break;
        case 2:
          va = a.c4_ppl;
          vb = b.c4_ppl;
          break;
        case 3:
          va = a.py_ppl;
          vb = b.py_ppl;
          break;
        case 4:
          va = a.val_ppl;
          vb = b.val_ppl;
          break;
        case 5:
          va = a[dom.kl];
          vb = b[dom.kl];
          break;
        case 6:
          va = a[dom.top1];
          vb = b[dom.top1];
          break;
        default:
          return dir * a.stage.localeCompare(b.stage);
      }
      // Missing values go last in both directions.
      const missingA = va === null || va === undefined;
      const missingB = vb === null || vb === undefined;
      if (missingA || missingB) return Number(missingA) - Number(missingB);
      return dir * (Number(va) - Number(vb));
    });
  }

  const formatDomainCell = (ppl, kl, top1, isTeacher, isActiveDomain) => {
    const sub = isTeacher
      ? "ref (0.00 / 100%)"
      : `KL ${fmtNum(kl, 2)} / ${top1 === null || top1 === undefined ? "n/a" : fmtPct(top1, 1)}`;
    const style = isActiveDomain ? "color:var(--text-primary);font-weight:700" : "";
    return `
      <div style="${style}">${fmtNum(ppl, 3)}</div>
      <div style="font-size:10.5px;color:var(--text-muted);font-weight:400">${escapeHtml(sub)}</div>`;
  };

  tbody.innerHTML = sorted
    .map((r) => {
      const isTeacher = r.id === "teacher";
      const isBest = r.id === "v10-stage1";
      const rowClass = isTeacher ? "teacher-row" : isBest ? "highlight-row is-best" : "";
      const activeKl = r[dom.kl];
      const activeTop1 = r[dom.top1];
      return `
        <tr class="${rowClass}">
          <td><strong>${escapeHtml(r.label)}</strong>${dagger(r)}</td>
          <td class="num">${formatDomainCell(r.wt2_ppl, r.wt2_kl, r.wt2_top1, isTeacher, dom.key === "wt2")}</td>
          <td class="num">${formatDomainCell(r.c4_ppl, r.c4_kl, r.c4_top1, isTeacher, dom.key === "c4")}</td>
          <td class="num">${formatDomainCell(r.py_ppl, r.py_kl, r.py_top1, isTeacher, dom.key === "py")}</td>
          <td class="num">${formatDomainCell(r.val_ppl, r.val_kl, r.val_top1, isTeacher, dom.key === "val")}</td>
          <td class="num">
            <div>${isTeacher ? "0.0000" : fmtNum(activeKl, 4)}</div>
            <div style="font-size:10.5px;color:var(--text-muted)">${escapeHtml(dom.shortLabel)}</div>
          </td>
          <td class="num">
            <div>${fmtPct(activeTop1, 2)}</div>
            <div style="font-size:10.5px;color:var(--text-muted)">${escapeHtml(dom.shortLabel)}</div>
          </td>
          <td>${escapeHtml(r.stage)}</td>
        </tr>`;
    })
    .join("");
  showUnsourcedNote("quality-note", rows);
}

// Shows UNSOURCED_NOTE in the element `id` when any of `items` is marked.
function showUnsourcedNote(id, items) {
  const note = document.getElementById(id);
  if (!note) return;
  note.textContent = UNSOURCED_NOTE;
  note.hidden = !items.some((x) => x.unsourced);
}

function initTableSorting() {
  const table = document.getElementById("quality-table");
  if (!table) return;
  const headers = [...table.querySelectorAll("thead th")];
  const buttons = headers.map((th, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sort-btn";
    btn.textContent = th.textContent;
    th.replaceChildren(btn);
    btn.addEventListener("click", () => {
      if (state.sortCol === idx) {
        state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      } else {
        state.sortCol = idx;
        state.sortDir = "asc";
      }
      headers.forEach((h, i) => {
        if (i === idx) {
          h.setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
        } else {
          h.removeAttribute("aria-sort");
        }
        buttons[i].dataset.dir = i === idx ? state.sortDir : "";
      });
      if (state.data) {
        renderQualityTable(state.data.qualityProgression, state.domain);
      }
    });
    return btn;
  });
}

function initDomainTabs() {
  const tabList = document.getElementById("ppl-domain-tabs");
  if (!tabList) return;
  const tabs = tabList.querySelectorAll(".tab-btn[data-domain]");
  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextDomain = btn.getAttribute("data-domain");
      if (!nextDomain || !DOMAINS[nextDomain]) return;
      state.domain = nextDomain;
      tabs.forEach((t) => {
        const active = t.getAttribute("data-domain") === nextDomain;
        t.classList.toggle("active", active);
        t.setAttribute("aria-pressed", active ? "true" : "false");
      });
      if (state.data) {
        renderPplChart(state.data.qualityProgression, state.domain);
        renderKlChart(state.data.qualityProgression, state.domain);
        renderQualityTable(state.data.qualityProgression, state.domain);
      }
    });
  });
}

function renderQaGrid(items) {
  const container = document.getElementById("qa-grid");
  if (!container || !Array.isArray(items)) return;

  container.innerHTML = items
    .map((item) => {
      const isBest = item.model.includes("v10-stage1");
      const isQat = item.model.includes("QAT") && !item.model.includes("Pre-QAT");
      const tagClass = isBest ? "tag-emerald" : isQat ? "tag-cyan" : "tag-amber";
      const tagText = isBest ? "10.5M QAT - 22/24 SEMANTIC" : isQat ? "QAT" : "PTQ BASELINE";
      const loopColor = item.loops.startsWith("0/") ? "var(--accent-emerald)" : "var(--accent-rose)";
      return `
        <article class="info-card" ${isBest ? 'style="border-color:rgba(16,185,129,0.5)"' : ""}>
          <span class="card-tag ${tagClass}">${escapeHtml(tagText)}</span>
          <h4 class="card-title">${escapeHtml(item.model)}${dagger(item)}</h4>
          <p class="card-body"><strong>Std Semantic:</strong> ${escapeHtml(item.stdSemantic)}</p>
          <p class="card-body"><strong>Std Exact:</strong> ${escapeHtml(item.stdExact)}</p>
          <p class="card-body"><strong>Additional 16:</strong> ${escapeHtml(item.addSemantic)}</p>
          <div class="card-metric" style="color:${loopColor}">Repetition Loops: ${escapeHtml(item.loops)}</div>
        </article>`;
    })
    .join("");
  showUnsourcedNote("qa-note", items);
}

function renderHeadToHeadBenchmarks(items) {
  const chart = document.getElementById("chart-h2h");
  const table = document.getElementById("h2h-table");
  if (!Array.isArray(items) || items.length === 0) return;

  if (chart) {
    const W = 960;
    const H = 246;
    const padL = 54;
    const padR = 24;
    const padT = 28;
    const padB = 46;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const slotW = plotW / items.length;
    const barW = Math.min(34, slotW * 0.22);
    const yOf = (v) => padT + plotH - (Math.max(0, Math.min(100, v)) / 100) * plotH;

    const grid = [0, 25, 50, 75, 100]
      .map((t) => {
        const y = yOf(t).toFixed(1);
        return `
          <line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="var(--border-hairline)" stroke-width="1"/>
          <text x="${padL - 8}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--text-muted)">${t}%</text>`;
      })
      .join("");

    const groups = items
      .map((item, idx) => {
        const cx = padL + idx * slotW + slotW / 2;
        const series = [
          { key: "v7", val: item.v7, fill: "var(--accent-rose)", label: "v7 Pre-QAT" },
          { key: "v10", val: item.v10, fill: "var(--accent-emerald)", label: "v10-stage1 (1.0 bpp)" },
          { key: "teacher", val: item.teacher, fill: "var(--accent-cyan)", label: "BF16 Teacher" },
        ];
        const totalW = barW * 3 + 8;
        const x0 = cx - totalW / 2;
        const bars = series
          .map((s, si) => {
            const x = x0 + si * (barW + 4);
            if (s.val === null || s.val === undefined) {
              return `<text x="${(x + barW / 2).toFixed(1)}" y="${(padT + plotH - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="var(--text-muted)">n/a</text>`;
            }
            const y = yOf(s.val);
            const h = Math.max(2, padT + plotH - y);
            return `
              <g>
                <title>${escapeHtml(item.name)} - ${escapeHtml(s.label)}: ${s.val.toFixed(1)}%</title>
                <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${s.fill}" opacity="${si === 1 ? "0.95" : "0.8"}"/>
                <text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(padT + 10, y - 5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="${s.fill}">${s.val.toFixed(1)}</text>
              </g>`;
          })
          .join("");
        return `
          <g>
            ${bars}
            <text x="${cx.toFixed(1)}" y="${H - 22}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--text-primary)">${escapeHtml(item.name)}</text>
            <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="9.5" fill="var(--text-muted)">${escapeHtml(item.metric)}</text>
          </g>`;
      })
      .join("");

    chart.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Head-to-head standard LLM benchmark accuracy comparing v7 PTQ, v10-stage1 1.0 bpp QAT, and BF16 teacher">
        ${grid}
        ${groups}
      </svg>
      <div class="chart-legend">
        <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-rose)"></span>v7 Pre-QAT PTQ</span>
        <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-emerald)"></span>v10-stage1 (10.5M QAT, 1.0 bpp)</span>
        <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-cyan)"></span>Original BF16 Teacher</span>
        ${unsourcedLegend(items)}
      </div>`;
  }

  if (table) {
    const tbody = table.querySelector("tbody");
    if (tbody) {
      tbody.innerHTML = items
        .map((item) => {
          const gain = item.v10 - item.v7;
          const gainStr = `${gain >= 0 ? "+" : ""}${gain.toFixed(2)} pp`;
          const tStr = item.teacher !== null && item.teacher !== undefined ? `${item.teacher.toFixed(2)}%` : "-";
          const rStr = item.retention !== null && item.retention !== undefined ? `${item.retention.toFixed(1)}%` : "-";
          return `
            <tr>
              <td><strong>${escapeHtml(item.name)}</strong>${dagger(item)}</td>
              <td>${escapeHtml(item.metric)}</td>
              <td class="num">${item.v7.toFixed(2)}%</td>
              <td class="num" style="color:var(--accent-emerald);font-weight:700">${item.v10.toFixed(2)}%</td>
              <td class="num" style="color:var(--accent-emerald)">${escapeHtml(gainStr)}</td>
              <td class="num" style="color:var(--accent-cyan)">${escapeHtml(tStr)}</td>
              <td class="num">${escapeHtml(rStr)}</td>
            </tr>`;
        })
        .join("");
    }
  }
}

function renderUpcomingBenchmarks(items) {
  const container = document.getElementById("upcoming-benchmarks");
  if (!container || !Array.isArray(items)) return;

  container.innerHTML = items
    .map((item) => {
      const inProgress = String(item.status || "").toLowerCase().includes("progress");
      const badgeColor = inProgress ? "var(--accent-amber)" : "var(--accent-cyan)";
      return `
        <span class="bench-pill">
          <strong>${escapeHtml(item.name)}</strong>
          <small>${escapeHtml(item.metric)}</small>
          <small style="color:${badgeColor};font-weight:600">${escapeHtml(item.status)}</small>
        </span>`;
    })
    .join("");
}

function renderFootprintViz() {
  const container = document.getElementById("footprint-viz");
  if (!container) return;

  // Measured sizes: docs/results.md (teacher in FP32, student export on disk) and
  // docs/tuning/PLAN.md (15,214 MiB free after loading v4 with HIP on a 24 GiB RX 7900 XTX).
  const teacherGb = 210;
  const diskGb = 45;
  const ngramGb = (38 * 2 ** 30) / 1e9;
  const deviceGib = 24;
  const freeGib = 15214 / 1024;
  const usedGib = deviceGib - freeGib;

  const W = 1040;
  const H = 236;
  const padL = 230;
  const padR = 130;
  const plotW = W - padL - padR;
  const xFull = (gb) => padL + (gb / teacherGb) * plotW;
  const xGpu = (gib) => padL + (gib / deviceGib) * plotW;

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Memory footprint: about 210 GB for the teacher resident in FP32, 45 GB student export on disk with a 38 GiB host-mapped n-gram table, and about 9 GiB of a 24 GiB GPU in use after loading the student">
      <text x="${padL}" y="18" font-size="11" font-weight="700" fill="var(--text-secondary)">FULL MODEL SCALE (0 - 210 GB)</text>

      <text x="${padL - 12}" y="49" text-anchor="end" font-size="12" font-weight="600" fill="var(--text-primary)">Teacher, FP32 resident</text>
      <rect x="${padL}" y="31" width="${plotW}" height="26" rx="5" fill="var(--accent-rose)" opacity="0.78"/>
      <text x="${(xFull(24) + 10).toFixed(1)}" y="48" font-size="11" font-weight="600" fill="#ffffff">All layers resident in FP32 (does not fit one DGX Spark)</text>
      <text x="${padL + plotW + 10}" y="49" font-size="12" font-weight="700" fill="var(--accent-rose)">~${teacherGb} GB</text>

      <text x="${padL - 12}" y="87" text-anchor="end" font-size="12" font-weight="700" fill="var(--accent-emerald)">1.0 bpp student on disk</text>
      <rect x="${padL}" y="69" width="${plotW}" height="26" rx="5" fill="var(--bg-code)" stroke="var(--border-hairline)"/>
      <rect x="${padL}" y="69" width="${(xFull(diskGb - ngramGb) - padL).toFixed(1)}" height="26" rx="5" fill="var(--accent-emerald)"/>
      <rect x="${xFull(diskGb - ngramGb).toFixed(1)}" y="69" width="${(xFull(diskGb) - xFull(diskGb - ngramGb)).toFixed(1)}" height="26" rx="2" fill="var(--accent-cyan)" opacity="0.7"/>
      <text x="${(xFull(diskGb) + 10).toFixed(1)}" y="86" font-size="11.5" font-weight="700" fill="var(--accent-emerald)">${diskGb} GB export, of which the 38 GiB n-gram table stays host-mapped</text>

      <line x1="${xFull(24).toFixed(1)}" y1="24" x2="${xFull(24).toFixed(1)}" y2="108" stroke="var(--accent-amber)" stroke-width="1.8" stroke-dasharray="5 3"/>
      <text x="${(xFull(24) + 5).toFixed(1)}" y="114" font-size="10.5" font-weight="700" fill="var(--accent-amber)">24 GiB GPU</text>

      <line x1="16" y1="136" x2="${W - 16}" y2="136" stroke="var(--border-hairline)" stroke-width="1"/>

      <text x="${padL}" y="160" font-size="11" font-weight="700" fill="var(--text-secondary)">RX 7900 XTX AFTER LOADING v4 WITH HIP (ZOOMED 0 - 24 GiB)</text>
      <text x="${padL - 12}" y="194" text-anchor="end" font-size="12" font-weight="600" fill="var(--text-primary)">Device memory</text>

      <rect x="${padL}" y="172" width="${plotW}" height="34" rx="6" fill="var(--bg-code)" stroke="var(--border-strong)"/>
      <rect x="${padL}" y="172" width="${(xGpu(usedGib) - padL).toFixed(1)}" height="34" rx="6" fill="var(--accent-emerald)" opacity="0.9"/>
      <text x="${((padL + xGpu(usedGib)) / 2).toFixed(1)}" y="193" text-anchor="middle" font-size="11.5" font-weight="700" fill="#062118">In use ~${usedGib.toFixed(1)} GiB</text>
      <text x="${((xGpu(usedGib) + xGpu(deviceGib)) / 2).toFixed(1)}" y="193" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--text-secondary)">15,214 MiB free</text>

      <line x1="${xGpu(deviceGib).toFixed(1)}" y1="166" x2="${xGpu(deviceGib).toFixed(1)}" y2="218" stroke="var(--accent-amber)" stroke-width="2" stroke-dasharray="5 3"/>
      <text x="${(xGpu(deviceGib) + 10).toFixed(1)}" y="193" font-size="12" font-weight="700" fill="var(--accent-amber)">24 GiB</text>

      ${[0, 6, 12, 18, 24]
        .map((gib) => `<text x="${xGpu(gib).toFixed(1)}" y="226" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">${gib} GiB</text>`)
        .join("")}
    </svg>
    <div class="chart-legend">
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-rose)"></span>Teacher in FP32 (~${teacherGb} GB)</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-emerald)"></span>Student weights and buffers on the GPU</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-cyan)"></span>Host-mapped n-gram table (38 GiB)</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-amber)"></span>24 GiB GPU</span>
    </div>`;
}

function hardwareGroup(row) {
  const hw = String(row.hardware || "").toLowerCase();
  const be = String(row.backend || "").toLowerCase();
  if (be.includes("vulkan")) {
    return { key: "vulkan", label: "RX 7900 XTX (Vulkan)", color: "var(--accent-amber)" };
  }
  if (hw.includes("7900") || be.includes("hip") || be.includes("rocm")) {
    return { key: "hip", label: "RX 7900 XTX (ROCm/HIP)", color: "var(--accent-cyan)" };
  }
  return { key: "cuda", label: "DGX Spark GB10 (CUDA)", color: "var(--accent-emerald)" };
}

function renderThroughputChart(items) {
  const container = document.getElementById("chart-throughput");
  if (!container || !Array.isArray(items) || items.length === 0) return;

  const sorted = [...items].sort((a, b) => Number(b.tokPerSec) - Number(a.tokPerSec));
  const maxVal = Math.max(...sorted.map((x) => Number(x.tokPerSec)), 100);
  const axisMax = Math.ceil(maxVal / 50) * 50;
  const ticks = [];
  for (let t = 0; t <= axisMax; t += 50) ticks.push(t);

  const W = 1080;
  const padL = 415;
  const padR = 115;
  const padT = 26;
  const padB = 38;
  const rowH = 34;
  const barH = 20;
  const plotW = W - padL - padR;
  const plotH = sorted.length * rowH;
  const H = padT + plotH + padB;

  const xOf = (v) => padL + (v / axisMax) * plotW;

  const grid = ticks
    .map((t) => {
      const x = xOf(t).toFixed(1);
      return `
        <line x1="${x}" y1="${padT - 4}" x2="${x}" y2="${padT + plotH + 4}" stroke="var(--border-hairline)" stroke-width="1"/>
        <text x="${x}" y="${padT + plotH + 19}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">${t}</text>`;
    })
    .join("");

  const bars = sorted
    .map((item, idx) => {
      const grp = hardwareGroup(item);
      const y = padT + idx * rowH + (rowH - barH) / 2;
      const bw = Math.max(4, xOf(Number(item.tokPerSec)) - padL);
      const shortHw = item.hardware.includes("7900") ? "7900 XTX" : "GB10";
      const shortBe = item.backend.replace(" (experimental)", "").replace("ROCm/", "");
      const labelText = `${shortHw} ${shortBe} | ${item.mode} (${item.model})`;
      const isPeak = idx === 0;
      return `
        <g>
          <title>${escapeHtml(item.hardware)} (${escapeHtml(item.backend)}) - ${escapeHtml(item.mode)} [${escapeHtml(item.model)}]: ${fmtNum(item.tokPerSec, 2)} tok/s. ${escapeHtml(item.notes)}</title>
          <text x="${padL - 10}" y="${(y + barH / 2 + 4).toFixed(1)}" text-anchor="end" font-size="11" font-weight="${isPeak ? "700" : "500"}" fill="${isPeak ? "var(--text-primary)" : "var(--text-secondary)"}">${escapeHtml(labelText)}</text>
          <rect x="${padL}" y="${y.toFixed(1)}" width="${plotW}" height="${barH}" rx="4" fill="var(--bg-code)" opacity="0.65"/>
          <rect x="${padL}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="4" fill="${grp.color}" opacity="${isPeak ? "0.96" : "0.82"}"/>
          <text x="${(padL + bw + 8).toFixed(1)}" y="${(y + barH / 2 + 4).toFixed(1)}" font-size="11.5" font-weight="700" fill="${isPeak ? grp.color : "var(--text-primary)"}">${fmtNum(item.tokPerSec, 2)} tok/s${item.unsourced ? " †" : ""}</text>
        </g>`;
    })
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Single-token decode throughput across AMD RX 7900 XTX and NVIDIA DGX Spark GB10">
      <text x="${padL}" y="14" font-size="11" font-weight="600" fill="var(--text-secondary)">Measured Single-Token Decode Throughput (tok/s, higher is better)</text>
      ${grid}
      ${bars}
      <text x="${padL + plotW / 2}" y="${H - 4}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">Tokens / second (tok/s)</text>
    </svg>
    <div class="chart-legend">
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-amber)"></span>AMD RX 7900 XTX (Vulkan)</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-cyan)"></span>AMD RX 7900 XTX (ROCm/HIP)</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-emerald)"></span>NVIDIA DGX Spark GB10 (CUDA)</span>
      ${unsourcedLegend(items)}
    </div>`;
}

function renderOptimizations(items) {
  const container = document.getElementById("opt-grid");
  if (!container || !Array.isArray(items)) return;

  const tagClassFor = (area) => {
    const a = String(area || "").toLowerCase();
    if (a.includes("quant") || a.includes("gpu")) return "tag-amber";
    if (a.includes("train") || a.includes("spec")) return "tag-emerald";
    return "tag-cyan";
  };

  container.innerHTML = items
    .map(
      (item) => `
      <article class="info-card">
        <span class="card-tag ${tagClassFor(item.area)}">${escapeHtml(item.area)}</span>
        <h4 class="card-title">${escapeHtml(item.title)}</h4>
        <p class="card-body">${escapeHtml(item.detail)}${item.unsourced ? ` ${UNSOURCED_NOTE}` : ""}</p>
        <div class="card-metric">${escapeHtml(item.impact)}${dagger(item)}</div>
      </article>`
    )
    .join("");
}

function renderMtpChart(items) {
  const container = document.getElementById("chart-mtp");
  if (!container || !Array.isArray(items) || items.length === 0) return;

  const W = 560;
  const rowH = 86;
  const padL = 18;
  const padR = 18;
  const padT = 26;
  const padB = 18;
  const H = padT + items.length * rowH + padB;
  const barX = padL;
  const barW = W - padL - padR - 140;

  const rowsSvg = items
    .map((item, idx) => {
      const y = padT + idx * rowH;
      const pct = Math.max(0, Math.min(100, Number(item.acceptPct)));
      const fillW = (pct / 100) * barW;
      const color = String(item.workload).startsWith("Code") ? "var(--accent-emerald)" : "var(--accent-cyan)";
      return `
        <g>
          <title>${escapeHtml(item.workload)}: ${escapeHtml(item.config)} - ${fmtPct(pct, 1)} accept, ${fmtNum(item.tokPerStep, 2)} tok/step</title>
          <text x="${barX}" y="${y + 15}" font-size="12" font-weight="700" fill="var(--text-primary)">${escapeHtml(item.workload)} Workload</text>
          <text x="${barX}" y="${y + 31}" font-size="10.5" fill="var(--text-secondary)">${escapeHtml(item.config)}${item.unsourced ? " †" : ""}</text>
          <rect x="${barX}" y="${y + 40}" width="${barW}" height="22" rx="5" fill="var(--bg-code)" stroke="var(--border-hairline)"/>
          <rect x="${barX}" y="${y + 40}" width="${fillW.toFixed(1)}" height="22" rx="5" fill="${color}" opacity="0.88"/>
          <text x="${(barX + fillW - 8).toFixed(1)}" y="${y + 55}" text-anchor="end" font-size="11" font-weight="700" fill="#061926">${fmtPct(pct, 1)}</text>

          <rect x="${barX + barW + 12}" y="${y + 40}" width="128" height="22" rx="5" fill="var(--bg-elevated)" stroke="var(--border-strong)"/>
          <text x="${barX + barW + 76}" y="${y + 55}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--accent-amber)">${fmtNum(item.tokPerStep, 2)} tok/step</text>
        </g>`;
    })
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="MTP speculative decoding acceptance rate and tokens per step">
      <text x="${barX}" y="14" font-size="11" font-weight="600" fill="var(--text-secondary)">Draft Acceptance Rate (%) &amp; Mean Tokens / Verification Step</text>
      ${rowsSvg}
    </svg>
    <div class="chart-legend">
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-emerald)"></span>Code Workloads</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-cyan)"></span>Prose Workload</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-amber)"></span>Effective tok/step</span>
      ${unsourcedLegend(items)}
    </div>`;
}

function renderFrSpecChart(items) {
  const container = document.getElementById("chart-frspec");
  if (!container || !Array.isArray(items) || items.length === 0) return;

  const p32 = items.find((x) => x.prefix === "32K") || items[0];
  const p64 = items.find((x) => x.prefix === "64K") || items[1];
  const groups = [
    { key: "wt2", label: "WikiText-2" },
    { key: "c4", label: "C4 Web" },
    { key: "cpython", label: "CPython" },
    { key: "val64", label: "Val64" },
  ];

  const W = 560;
  const H = 264;
  const padL = 48;
  const padR = 20;
  const padT = 34;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yMin = 80;
  const yMax = 100;
  const yOf = (v) => padT + plotH - ((Math.max(yMin, Math.min(yMax, v)) - yMin) / (yMax - yMin)) * plotH;
  const ticks = [80, 85, 90, 95, 100];

  const grid = ticks
    .map((t) => {
      const y = yOf(t).toFixed(1);
      return `
        <line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="var(--border-hairline)" stroke-width="1"/>
        <text x="${padL - 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--text-muted)">${t}%</text>`;
    })
    .join("");

  const slotW = plotW / groups.length;
  const barW = Math.min(36, slotW * 0.3);
  const gap = 8;

  const bars = groups
    .map((g, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const v32 = Number(p32[g.key]);
      const v64 = Number(p64[g.key]);
      const y32 = yOf(v32);
      const y64 = yOf(v64);
      const x32 = cx - barW - gap / 2;
      const x64 = cx + gap / 2;
      return `
        <g>
          <title>${escapeHtml(g.label)}: 32K prefix = ${fmtPct(v32, 1)}, 64K prefix = ${fmtPct(v64, 1)}</title>
          <rect x="${x32.toFixed(1)}" y="${y32.toFixed(1)}" width="${barW.toFixed(1)}" height="${(padT + plotH - y32).toFixed(1)}" rx="4" fill="var(--accent-cyan)" opacity="0.86"/>
          <text x="${(x32 + barW / 2).toFixed(1)}" y="${(y32 - 5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="var(--accent-cyan)">${fmtPct(v32, 1)}</text>

          <rect x="${x64.toFixed(1)}" y="${y64.toFixed(1)}" width="${barW.toFixed(1)}" height="${(padT + plotH - y64).toFixed(1)}" rx="4" fill="var(--accent-emerald)" opacity="0.92"/>
          <text x="${(x64 + barW / 2).toFixed(1)}" y="${(y64 - 5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--accent-emerald)">${fmtPct(v64, 1)}</text>

          <text x="${cx.toFixed(1)}" y="${H - 18}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--text-secondary)">${escapeHtml(g.label)}</text>
        </g>`;
    })
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="FR-Spec 32K vs 64K token coverage across four evaluation corpora">
      <text x="${padL}" y="16" font-size="11" font-weight="600" fill="var(--text-secondary)">Token Coverage by Vocab Prefix (80% - 100% scale)</text>
      ${grid}
      ${bars}
    </svg>
    <div class="chart-legend">
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-cyan)"></span>32K Prefix (--mtp-topv 32768)</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent-emerald)"></span>64K Prefix (--mtp-topv 65536)</span>
      ${unsourcedLegend(items)}
    </div>`;
}

function renderResearchGrid(items) {
  const container = document.getElementById("research-grid");
  if (!container || !Array.isArray(items)) return;

  container.innerHTML = items
    .map((doc) => {
      const cleanPath = String(doc.path || "").replace(/^\/+/, "");
      const isBrief = cleanPath.startsWith("docs/research/");
      // The source repository is private, so the path is shown without a link.
      return `
        <article class="info-card">
          <span class="card-tag ${isBrief ? "tag-cyan" : "tag-amber"}">${isBrief ? "RESEARCH BRIEF" : "ENGINEERING LOG"}</span>
          <h4 class="card-title">${escapeHtml(doc.title)}</h4>
          <p class="card-body">${escapeHtml(doc.summary)}</p>
          <div class="research-path">${escapeHtml(cleanPath)} (private repository)</div>
        </article>`;
    })
    .join("");
}

function renderLoadError(err) {
  const isFileProto = window.location.protocol === "file:";
  const hint = isFileProto
    ? "Browsers block fetch('./site-data.json') over file://. Serve this folder over HTTP, for example with: python3 -m http.server 8000"
    : `Failed to load ./site-data.json (${err?.message || "unknown error"}).`;

  const banner = `
    <article class="info-card" style="grid-column:1 / -1;border-color:var(--accent-amber)">
      <span class="card-tag tag-amber">DATA LOAD NOTICE</span>
      <h4 class="card-title">Unable to fetch ./site-data.json</h4>
      <p class="card-body">${escapeHtml(hint)}</p>
    </article>`;

  const heroStats = document.getElementById("hero-stats");
  if (heroStats) heroStats.innerHTML = banner;

  for (const id of ["chart-ppl", "chart-kl", "chart-throughput", "chart-mtp", "chart-frspec"]) {
    const el = document.getElementById(id);
    if (el) {
      el.innerHTML = `<p style="padding:16px;color:var(--text-secondary);font-family:var(--font-mono);font-size:12px">${escapeHtml(hint)}</p>`;
    }
  }
}

async function bootstrap() {
  initThemeToggle();
  initCopyButtons();
  initDomainTabs();
  initTableSorting();
  renderFootprintViz();

  try {
    const res = await fetch("./site-data.json", { cache: "no-cache" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    state.data = data;

    renderHeroStats(data.heroStats);
    renderPplChart(data.qualityProgression, state.domain);
    renderKlChart(data.qualityProgression, state.domain);
    renderQualityTable(data.qualityProgression, state.domain);
    renderQaGrid(data.qaResults);
    renderHeadToHeadBenchmarks(data.headToHeadBenchmarks);
    renderUpcomingBenchmarks(data.upcomingBenchmarks);
    renderThroughputChart(data.throughput);
    renderOptimizations(data.optimizations);
    renderMtpChart(data.mtpSpecs);
    renderFrSpecChart(data.frSpecCoverage);
    renderResearchGrid(data.researchDocs);
  } catch (err) {
    renderLoadError(err);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrap);
} else {
  bootstrap();
}
