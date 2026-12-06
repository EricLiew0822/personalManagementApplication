// Turns DashboardData into printable A4 HTML.
// Content, order and wording mirror MoneyDashboard.tsx; keep the two in sync.
// Charts and swatches are SVG: browsers drop background colours when printing, SVG colours survive
import { MONTH_NAMES, formatSen, longDate, monthLabel, shortDate } from "../hooks/moneyShared";
import { DashboardData, MonthFlow, axisText, niceMax } from "./dashboard";

const BLUE = "#2a78d6"; // Income
const ORANGE = "#eb6834"; // Spent

// Titles, categories and account names are user input; always escape before putting them in HTML
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Bar with rounded top, flat on the baseline
function column(x: number, y: number, w: number, h: number, color: string): string {
  if (h <= 0) return "";
  const r = Math.min(4, h, w / 2);
  return `<path d="M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z" fill="${color}"/>`;
}

// Income vs spending: two bars per month; the shown month's label is bold (as on screen)
function trendSvg(trend: MonthFlow[], shownMonth: string): string {
  const W = 660;
  const H = 170;
  const left = 56;
  const top = 12;
  const plotH = 130;
  const plotW = W - left - 6;
  const max = niceMax(
    Math.max(...trend.map((m) => Math.max(m.incomeSen, m.spentSen))) / 100,
  );
  const band = plotW / trend.length;
  const bar = 20;
  let out = "";
  for (let i = 0; i <= 4; i++) {
    const y = top + plotH - (plotH * i) / 4;
    out += `<line x1="${left}" x2="${W - 6}" y1="${y}" y2="${y}" stroke="#e3e3e3" stroke-width="1"/>`;
    out += `<text x="${left - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#666">${axisText((max * i) / 4, max)}</text>`;
  }
  trend.forEach((m, i) => {
    const centre = left + band * i + band / 2;
    const hi = (m.incomeSen / 100 / max) * plotH;
    const hs = (m.spentSen / 100 / max) * plotH;
    const active = m.month === shownMonth;
    out += column(centre - bar - 1, top + plotH - hi, bar, hi, BLUE);
    out += column(centre + 1, top + plotH - hs, bar, hs, ORANGE);
    out += `<text x="${centre}" y="${top + plotH + 18}" text-anchor="middle" font-size="12" ${
      active ? 'font-weight="bold" fill="#191919"' : 'fill="#666"'
    }>${MONTH_NAMES[Number(m.month.slice(5)) - 1]}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg">${out}</svg>`;
}

// Category bar (track + blue fill)
function barSvg(percentOfMax: number): string {
  const w = percentOfMax > 0 ? Math.max((percentOfMax / 100) * 660, 2) : 0;
  return `<svg class="bar" viewBox="0 0 660 10" width="100%" xmlns="http://www.w3.org/2000/svg"><rect width="660" height="10" rx="4" fill="#ececec"/><rect width="${w.toFixed(1)}" height="10" rx="4" fill="${BLUE}"/></svg>`;
}

// shownMonth: which month's figures appear under the trend chart (the month tapped on screen)
export function buildDashboardHtml(
  d: DashboardData,
  userName: string,
  shownMonth: string = d.month,
): string {
  const info = (label: string, value: string, bold = false) =>
    `<tr${bold ? ' class="b"' : ""}><td>${label}</td><td class="n">${value}</td></tr>`;
  const none = `<div class="muted">No spending in this month.</div>`;
  const ofIncome = (pct: number | null) =>
    pct === null ? "No income yet" : `${pct.toFixed(0)}% of income`;
  const tile = (label: string, value: string, note: string) =>
    `<td class="tile"><div class="muted">${label}</div><div class="value">${value}</div><div class="muted">${note}</div></td>`;
  const key = (color: string, label: string) =>
    `<svg class="key" viewBox="0 0 10 10"><rect width="10" height="10" rx="2" fill="${color}"/></svg><span>${label}</span>`;

  const biggest = d.categories[0]?.sen ?? 0;
  const shown = d.trend.find((m) => m.month === shownMonth) ?? d.trend[d.trend.length - 1];
  const change =
    d.spentChangePct === null
      ? "Nothing to compare"
      : `${d.spentChangePct >= 0 ? "+" : "-"}${Math.abs(d.spentChangePct).toFixed(0)}% vs last month`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Dashboard ${escapeHtml(d.monthText)}</title>
<style>
  @page { size: A4; margin: 11mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: Helvetica, Arial, sans-serif; color: #191919; font-size: 13px; margin: 0; }
  h1 { font-size: 20px; margin: 0; text-align: center; }
  .month { font-size: 16px; font-weight: bold; text-align: center; margin: 4px 0 2px; }
  .printed { text-align: center; }
  h2 { font-size: 15px; margin: 11px 0 6px; break-after: avoid; page-break-after: avoid; }
  .muted { color: #666; font-size: 12px; }
  .value { font-size: 17px; font-weight: bold; margin: 3px 0; }
  table { width: 100%; border-collapse: collapse; }
  .card { border: 1px solid #ddd; border-radius: 10px; padding: 8px 12px; }
  .tiles { border-collapse: separate; border-spacing: 10px; margin: 0 -10px; width: calc(100% + 20px); }
  .tile { border: 1px solid #ddd; border-radius: 10px; padding: 7px 12px; width: 50%; }
  .info td { padding: 3px 0; }
  .info .b td { font-weight: bold; }
  .n { text-align: right; white-space: nowrap; }
  .share { width: 46px; color: #666; font-size: 12px; }
  .shown { font-weight: bold; margin: 8px 0 2px; }
  .category { margin-bottom: 7px; }
  .category:last-child { margin-bottom: 0; }
  .bar { display: block; margin-top: 4px; }
  .key { display: inline-block; width: 10px; height: 10px; margin: 0 6px 0 0; }
  .key + span { margin-right: 16px; }
  tr, svg, .keep, .category { break-inside: avoid; page-break-inside: avoid; }
</style>
</head>
<body>
  <h1>Dashboard</h1>
  <div class="month">${escapeHtml(d.monthText)}</div>
  <div class="muted printed">${escapeHtml(userName)} &middot; Printed on ${longDate(d.today)}</div>

  <table class="tiles">
    <tr>
      ${tile("Income", formatSen(d.flow.incomeSen), `${d.transactionCount} transaction(s)`)}
      ${tile("Spent", formatSen(d.flow.spentSen), change)}
    </tr>
    <tr>
      ${tile("Invested (net)", formatSen(d.flow.investedSen), ofIncome(d.flow.investedPct))}
      ${tile("Saved", formatSen(d.flow.savedSen), ofIncome(d.flow.savedPct))}
    </tr>
  </table>

  <div class="keep">
    <h2>Income and spending (RM)</h2>
    <div class="card">
      <div style="margin-bottom:6px">${key(BLUE, "Income")}${key(ORANGE, "Spent")}</div>
      ${trendSvg(d.trend, shown.month)}
      <div class="shown">${monthLabel(shown.month)}</div>
      <table class="info"><tbody>
        ${info("Income", formatSen(shown.incomeSen))}
        ${info("Spent", formatSen(shown.spentSen))}
        ${info("Invested (net)", formatSen(shown.investedSen))}
        ${info("Saved", formatSen(shown.savedSen), true)}
      </tbody></table>
    </div>
  </div>

  <h2>Spending by category</h2>
  <div class="card">${
    d.categories.length === 0
      ? none
      : d.categories
          .map(
            (c) => `<div class="category">
      <table><tr><td>${escapeHtml(c.name)}</td><td class="n"><b>${formatSen(c.sen)}</b></td><td class="n share">${c.percent.toFixed(0)}%</td></tr></table>
      ${barSvg(biggest > 0 ? (c.sen / biggest) * 100 : 0)}
    </div>`,
          )
          .join("")
  }</div>

  <div class="keep">
    <h2>Largest expenses</h2>
    <div class="card">${
      d.topExpenses.length === 0
        ? none
        : `<table class="info"><tbody>${d.topExpenses
            .map((t) =>
              info(
                `${shortDate(t.date)}&nbsp; ${escapeHtml(t.title || t.category || "-")}`,
                formatSen(t.amountSen),
              ),
            )
            .join("")}</tbody></table>`
    }</div>
  </div>

  <div class="keep">
    <h2>Net worth today</h2>
    <div class="card"><table class="info"><tbody>
      ${info("Cash &amp; accounts", formatSen(d.worth.cashSen))}
      ${info("Investments", formatSen(d.worth.investmentsSen))}
      ${info("Debts", formatSen(-d.worth.debtsSen))}
      ${info("Net worth", formatSen(d.worth.netWorthSen), true)}
    </tbody></table></div>
  </div>
</body>
</html>`;
}
