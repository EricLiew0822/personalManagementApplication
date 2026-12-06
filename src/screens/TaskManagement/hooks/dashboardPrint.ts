import { Platform } from "react-native";
import * as Print from "expo-print";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { TaskItem } from "../types/taskTypes";
import { parseDDMMYYYYToDate } from "../views/TaskListView";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatPercent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

function truncateLabel(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, Math.max(1, maxLen - 1))}…`;
}

function getStatusBadgeColors(status: string): { bg: string; fg: string } {
  if (status === "Completed") return { bg: "#DCFCE7", fg: "#166534" };
  if (status === "In Progress") return { bg: "#DBEAFE", fg: "#1D4ED8" };
  return { bg: "#F1F5F9", fg: "#334155" };
}

function getPriorityBadgeColors(priority: string): { bg: string; fg: string } {
  const norm = priority.toLowerCase();
  if (norm === "urgent") return { bg: "#FCE7F3", fg: "#BE185D" };
  if (norm === "high") return { bg: "#FEE2E2", fg: "#B91C1C" };
  if (norm === "medium") return { bg: "#FEF3C7", fg: "#B45309" };
  if (norm === "low") return { bg: "#E0F2FE", fg: "#0369A1" };
  return { bg: "#F1F5F9", fg: "#475569" };
}

function normalizeCategoryLabel(raw?: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed || trimmed === "-" || trimmed.toLowerCase() === "inbox") {
    return "Uncategorized";
  }
  return trimmed;
}

function buildNiceAxisTicks(maxVal: number): {
  niceMax: number;
  ticks: number[];
} {
  if (maxVal <= 4) return { niceMax: 4, ticks: [4, 2, 0] };
  if (maxVal <= 6) return { niceMax: 6, ticks: [6, 4, 2, 0] };
  if (maxVal <= 10) return { niceMax: 10, ticks: [10, 5, 0] };
  const step = Math.ceil(maxVal / 4 / 2) * 2;
  const niceMax = step * 4;
  return {
    niceMax,
    ticks: [niceMax, step * 3, step * 2, step, 0],
  };
}

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleInDegrees: number
): { x: number; y: number } {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: cx + radius * Math.cos(angleInRadians),
    y: cy + radius * Math.sin(angleInRadians),
  };
}

function describeDonutArcPath(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

type ChartBarDatum = {
  label: string;
  count: number;
  color: string;
};

/**
 * Pure inline SVG vertical column bar chart for mobile/desktop PDF compatibility.
 */
function renderVerticalBarChartSvg(
  bars: ChartBarDatum[],
  totalCount: number
): string {
  const svgWidth = 340;
  const svgHeight = 192;
  const padLeft = 30;
  const padRight = 14;
  const padTop = 22;
  const padBottom = 42;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const rawMax = Math.max(1, ...bars.map((b) => b.count));
  const { niceMax, ticks } = buildNiceAxisTicks(rawMax);

  const gridLines = ticks
    .map((tick) => {
      const y = padTop + plotH - (tick / niceMax) * plotH;
      const isBaseline = tick === 0;
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${svgWidth - padRight}" y2="${y.toFixed(1)}"
          stroke="${isBaseline ? "#CBD5E1" : "#E2E8F0"}"
          stroke-width="${isBaseline ? "1.2" : "1"}"
          ${isBaseline ? "" : 'stroke-dasharray="3,3"'} />
        <text x="${padLeft - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end"
          font-size="9.5" fill="#64748B">${tick}</text>
      `;
    })
    .join("");

  const slotW = bars.length > 0 ? plotW / bars.length : plotW;
  const barW = Math.min(44, Math.max(18, slotW * 0.52));

  const columns = bars
    .map((bar, idx) => {
      const cx = padLeft + slotW * idx + slotW / 2;
      const barH = bar.count > 0 ? Math.max(4, (bar.count / niceMax) * plotH) : 0;
      const barX = cx - barW / 2;
      const barY = padTop + plotH - barH;
      const pct = formatPercent(bar.count, totalCount);
      const valY = Math.max(13, barY - 6);

      return `
        <g>
          ${
            barH > 0
              ? `<rect x="${barX.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5" ry="5" fill="${bar.color}" />`
              : `<line x1="${barX.toFixed(1)}" y1="${(padTop + plotH).toFixed(1)}" x2="${(barX + barW).toFixed(1)}" y2="${(padTop + plotH).toFixed(1)}" stroke="#CBD5E1" stroke-width="2" />`
          }
          <text x="${cx.toFixed(1)}" y="${valY.toFixed(1)}" text-anchor="middle"
            font-size="10.5" font-weight="700" fill="#0F172A">${bar.count}</text>
          <text x="${cx.toFixed(1)}" y="${(padTop + plotH + 16).toFixed(1)}" text-anchor="middle"
            font-size="10" font-weight="600" fill="#334155">${escapeHtml(truncateLabel(bar.label, 12))}</text>
          <text x="${cx.toFixed(1)}" y="${(padTop + plotH + 29).toFixed(1)}" text-anchor="middle"
            font-size="9" fill="#64748B">${pct}%</text>
        </g>
      `;
    })
    .join("");

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}"
      width="100%" preserveAspectRatio="xMidYMid meet" class="chart-svg">
      ${gridLines}
      ${columns}
    </svg>
  `;
}

/**
 * Pure inline SVG donut chart for completion overview (Completed vs Incomplete + Overdue).
 */
function renderCompletionDonutSvg(
  completedCount: number,
  incompleteCount: number,
  overdueCount: number,
  totalCount: number
): string {
  const svgWidth = 340;
  const svgHeight = 192;
  const cx = 92;
  const cy = 96;
  const radius = 58;
  const strokeWidth = 22;
  const completionPct = formatPercent(completedCount, totalCount);
  const incompletePct = formatPercent(incompleteCount, totalCount);
  const overduePct = formatPercent(overdueCount, totalCount);

  let ringMarkup = "";
  if (totalCount <= 0) {
    ringMarkup = `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#E2E8F0" stroke-width="${strokeWidth}" />`;
  } else if (completedCount === totalCount) {
    ringMarkup = `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#2E9E5B" stroke-width="${strokeWidth}" />`;
  } else if (completedCount === 0) {
    ringMarkup = `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#6366F1" stroke-width="${strokeWidth}" />`;
  } else {
    const completedAngle = (completedCount / totalCount) * 360;
    const completedArc = describeDonutArcPath(cx, cy, radius, 0, completedAngle);
    const incompleteArc = describeDonutArcPath(cx, cy, radius, completedAngle, 360);
    ringMarkup = `
      <path d="${completedArc}" fill="none" stroke="#2E9E5B" stroke-width="${strokeWidth}" />
      <path d="${incompleteArc}" fill="none" stroke="#6366F1" stroke-width="${strokeWidth}" />
    `;
  }

  const legendItems = [
    {
      label: "Completed",
      value: `${completedCount} (${completionPct}%)`,
      color: "#2E9E5B",
    },
    {
      label: "Incomplete",
      value: `${incompleteCount} (${incompletePct}%)`,
      color: "#6366F1",
    },
    {
      label: "Overdue",
      value: `${overdueCount} (${overduePct}%)`,
      color: "#DC2626",
    },
  ];

  const legendMarkup = legendItems
    .map((item, idx) => {
      const y = 52 + idx * 42;
      return `
        <g>
          <rect x="180" y="${y}" width="10" height="10" rx="3" fill="${item.color}" />
          <text x="197" y="${y + 9}" font-size="10.5" font-weight="600" fill="#334155">${escapeHtml(item.label)}</text>
          <text x="197" y="${y + 23}" font-size="10" fill="#64748B">${escapeHtml(item.value)}</text>
        </g>
      `;
    })
    .join("");

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}"
      width="100%" preserveAspectRatio="xMidYMid meet" class="chart-svg">
      ${ringMarkup}
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="20" font-weight="700" fill="#0F172A">${completionPct}%</text>
      <text x="${cx}" y="${cy + 15}" text-anchor="middle" font-size="9.5" fill="#64748B">${totalCount} ${totalCount === 1 ? "task" : "tasks"}</text>
      ${legendMarkup}
    </svg>
  `;
}

/**
 * Pure inline SVG horizontal bar chart for Tasks by Category.
 */
function renderCategoryBarChartSvg(
  topCategories: [string, number][],
  totalCount: number
): string {
  if (topCategories.length === 0) {
    return `<div class="chart-empty">No categories assigned yet.</div>`;
  }

  const svgWidth = 340;
  const rowHeight = 28;
  const padTop = 8;
  const padBottom = 8;
  const svgHeight = padTop + padBottom + topCategories.length * rowHeight;
  const labelW = 98;
  const valueW = 58;
  const trackX = labelW + 6;
  const trackW = svgWidth - trackX - valueW - 8;
  const maxCount = Math.max(1, ...topCategories.map(([, c]) => c));
  const palette = ["#4573D2", "#7C3AED", "#0EA5E9", "#10B981", "#F59E0B", "#EC4899"];

  const rowsMarkup = topCategories
    .map(([name, count], idx) => {
      const y = padTop + idx * rowHeight;
      const pct = formatPercent(count, totalCount);
      const fillW = Math.max(4, (count / maxCount) * trackW);
      const color = palette[idx % palette.length];
      return `
        <g>
          <text x="${labelW}" y="${y + 16}" text-anchor="end" font-size="10" font-weight="600" fill="#334155">${escapeHtml(truncateLabel(name, 14))}</text>
          <rect x="${trackX}" y="${y + 6}" width="${trackW}" height="12" rx="4" fill="#E2E8F0" />
          <rect x="${trackX}" y="${y + 6}" width="${fillW.toFixed(1)}" height="12" rx="4" fill="${color}" />
          <text x="${trackX + trackW + 8}" y="${y + 16}" text-anchor="start" font-size="9.5" font-weight="600" fill="#475569">${count} (${pct}%)</text>
        </g>
      `;
    })
    .join("");

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}"
      width="100%" preserveAspectRatio="xMidYMid meet" class="chart-svg">
      ${rowsMarkup}
    </svg>
  `;
}

/**
 * Pure inline SVG 14-day cumulative completion area & line graph matching TaskDashboardView.
 */
function renderCompletionTrendSvg(taskArray: TaskItem[], now: Date): string {
  const numDays = 14;
  const trendDays: {
    dateLabel: string;
    totalCount: number;
    completedCount: number;
  }[] = [];

  for (let i = numDays - 1; i >= 0; i--) {
    const d = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - i,
      23,
      59,
      59,
      999
    );
    const dayEndMs = d.getTime();
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");

    const tasksUpToDay = taskArray.filter((t) => {
      const createdMs = t.startDate && t.startDate > 0 ? t.startDate : 0;
      return createdMs <= dayEndMs;
    });
    const completedUpToDay = tasksUpToDay.filter((t) => {
      if (t.status !== "Completed") return false;
      const doneMs =
        t.updatedDate && t.updatedDate > 0
          ? t.updatedDate
          : t.startDate && t.startDate > 0
          ? t.startDate
          : 0;
      return doneMs <= dayEndMs;
    });

    trendDays.push({
      dateLabel: `${dd}/${mm}`,
      totalCount: tasksUpToDay.length,
      completedCount: completedUpToDay.length,
    });
  }

  const svgWidth = 680;
  const svgHeight = 198;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 26;
  const padBottom = 30;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const rawMax = Math.max(
    4,
    ...trendDays.map((d) => Math.max(d.totalCount, d.completedCount))
  );
  const { niceMax, ticks } = buildNiceAxisTicks(rawMax);

  const getX = (idx: number) =>
    padLeft + (numDays > 1 ? (idx / (numDays - 1)) * plotW : plotW / 2);
  const getY = (val: number) => padTop + plotH - (val / niceMax) * plotH;
  const baselineY = padTop + plotH;

  const gridLines = ticks
    .map((tick) => {
      const y = getY(tick);
      const isBaseline = tick === 0;
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${svgWidth - padRight}" y2="${y.toFixed(1)}"
          stroke="${isBaseline ? "#CBD5E1" : "#E2E8F0"}"
          stroke-width="${isBaseline ? "1.2" : "1"}"
          ${isBaseline ? "" : 'stroke-dasharray="3,3"'} />
        <text x="${padLeft - 7}" y="${(y + 3.5).toFixed(1)}" text-anchor="end"
          font-size="9.5" fill="#64748B">${tick}</text>
      `;
    })
    .join("");

  const totalLinePts = trendDays
    .map((d, idx) => `${getX(idx).toFixed(1)},${getY(d.totalCount).toFixed(1)}`)
    .join(" ");
  const completedLinePts = trendDays
    .map(
      (d, idx) =>
        `${getX(idx).toFixed(1)},${getY(d.completedCount).toFixed(1)}`
    )
    .join(" ");

  const firstX = getX(0).toFixed(1);
  const lastX = getX(numDays - 1).toFixed(1);
  const totalAreaPts = `${firstX},${baselineY.toFixed(1)} ${totalLinePts} ${lastX},${baselineY.toFixed(1)}`;
  const completedAreaPts = `${firstX},${baselineY.toFixed(1)} ${completedLinePts} ${lastX},${baselineY.toFixed(1)}`;

  const pointMarkers = trendDays
    .map((d, idx) => {
      const x = getX(idx);
      const ty = getY(d.totalCount);
      const cy = getY(d.completedCount);
      const showLabel = idx === 0 || idx === numDays - 1 || idx % 2 === 0;
      return `
        <circle cx="${x.toFixed(1)}" cy="${ty.toFixed(1)}" r="3" fill="#4573D2" stroke="#FFFFFF" stroke-width="1" />
        <circle cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" r="3" fill="#2E9E5B" stroke="#FFFFFF" stroke-width="1" />
        ${
          showLabel
            ? `<text x="${x.toFixed(1)}" y="${(baselineY + 16).toFixed(1)}" text-anchor="middle" font-size="9" fill="#64748B">${escapeHtml(d.dateLabel)}</text>`
            : ""
        }
      `;
    })
    .join("");

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}"
      width="100%" preserveAspectRatio="xMidYMid meet" class="chart-svg">
      <!-- Top Legend -->
      <rect x="${padLeft}" y="6" width="10" height="10" rx="2" fill="#4573D2" />
      <text x="${padLeft + 15}" y="14.5" font-size="10" font-weight="600" fill="#334155">Total tasks</text>
      <rect x="${padLeft + 92}" y="6" width="10" height="10" rx="2" fill="#2E9E5B" />
      <text x="${padLeft + 107}" y="14.5" font-size="10" font-weight="600" fill="#334155">Completed tasks</text>

      ${gridLines}
      <polygon points="${totalAreaPts}" fill="rgba(69, 115, 210, 0.14)" />
      <polygon points="${completedAreaPts}" fill="rgba(46, 158, 91, 0.18)" />
      <polyline points="${totalLinePts}" fill="none" stroke="#4573D2" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
      <polyline points="${completedLinePts}" fill="none" stroke="#2E9E5B" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
      ${pointMarkers}
    </svg>
  `;
}

export function buildDashboardPdfHtml(taskArray: TaskItem[]): string {
  const now = new Date();
  const todayStartMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  ).getTime();

  const totalCount = taskArray.length;
  const completedList = taskArray.filter((t) => t.status === "Completed");
  const incompleteList = taskArray.filter((t) => t.status !== "Completed");
  const overdueList = incompleteList.filter((t) => {
    const dueObj = parseDDMMYYYYToDate(t.dueDate);
    return Boolean(dueObj && dueObj.getTime() < todayStartMs);
  });

  const completionPct = formatPercent(completedList.length, totalCount);

  const todoCount = taskArray.filter(
    (t) => (t.status || "To Do") === "To Do"
  ).length;
  const inProgressCount = taskArray.filter(
    (t) => t.status === "In Progress"
  ).length;
  const completedCount = completedList.length;

  const urgentCount = taskArray.filter(
    (t) => (t.priority || "").toLowerCase() === "urgent"
  ).length;
  const highCount = taskArray.filter(
    (t) => (t.priority || "").toLowerCase() === "high"
  ).length;
  const mediumCount = taskArray.filter(
    (t) => (t.priority || "").toLowerCase() === "medium"
  ).length;
  const lowCount = taskArray.filter(
    (t) => (t.priority || "").toLowerCase() === "low"
  ).length;

  const categoryCounts = new Map<string, number>();
  taskArray.forEach((t) => {
    const label = normalizeCategoryLabel(t.category);
    categoryCounts.set(label, (categoryCounts.get(label) ?? 0) + 1);
  });
  const topCategories = Array.from(categoryCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const statusBars: ChartBarDatum[] = [
    { label: "To Do", count: todoCount, color: "#64748B" },
    { label: "In Progress", count: inProgressCount, color: "#4573D2" },
    { label: "Completed", count: completedCount, color: "#2E9E5B" },
  ];

  const priorityBars: ChartBarDatum[] = [
    { label: "Urgent", count: urgentCount, color: "#DB2777" },
    { label: "High", count: highCount, color: "#DC4C3E" },
    { label: "Medium", count: mediumCount, color: "#D97706" },
    { label: "Low", count: lowCount, color: "#0284C7" },
  ];

  const statusBarChartSvg = renderVerticalBarChartSvg(statusBars, totalCount);
  const completionDonutSvg = renderCompletionDonutSvg(
    completedCount,
    incompleteList.length,
    overdueList.length,
    totalCount
  );
  const priorityBarChartSvg = renderVerticalBarChartSvg(
    priorityBars,
    totalCount
  );
  const categoryBarChartSvg = renderCategoryBarChartSvg(
    topCategories,
    totalCount
  );
  const completionTrendSvg = renderCompletionTrendSvg(taskArray, now);

  const sortedTasks = [...taskArray].sort((a, b) => {
    const aDone = a.status === "Completed" ? 1 : 0;
    const bDone = b.status === "Completed" ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return (b.updatedDate ?? 0) - (a.updatedDate ?? 0);
  });

  const taskRowsHtml =
    sortedTasks.length === 0
      ? `<tr><td colspan="6" class="empty-cell">No tasks available yet.</td></tr>`
      : sortedTasks
          .map((task) => {
            const status = task.status || "To Do";
            const priority = task.priority || "None";
            const statusColor = getStatusBadgeColors(status);
            const priorityColor = getPriorityBadgeColors(priority);
            const dueObj = parseDDMMYYYYToDate(task.dueDate);
            const isOverdue =
              status !== "Completed" &&
              Boolean(dueObj && dueObj.getTime() < todayStartMs);
            const progress =
              typeof task.progressPercent === "number"
                ? Math.max(0, Math.min(100, Math.round(task.progressPercent)))
                : status === "Completed"
                ? 100
                : 0;
            const catRaw = (task.category || "").trim();
            const displayCat =
              !catRaw || catRaw === "-" || catRaw.toLowerCase() === "inbox"
                ? "—"
                : catRaw;

            return `
              <tr>
                <td class="title-cell">${escapeHtml(
                  task.taskTitle || "Untitled task"
                )}</td>
                <td>
                  <span class="badge" style="background:${statusColor.bg};color:${statusColor.fg};">
                    ${escapeHtml(status)}
                  </span>
                </td>
                <td>
                  <span class="badge" style="background:${priorityColor.bg};color:${priorityColor.fg};">
                    ${escapeHtml(priority)}
                  </span>
                </td>
                <td>${escapeHtml(displayCat)}</td>
                <td class="${isOverdue ? "overdue-text" : ""}">
                  ${escapeHtml((task.dueDate || "").trim() || "—")}${
              isOverdue ? " (Overdue)" : ""
            }
                </td>
                <td>${progress}%</td>
              </tr>
            `;
          })
          .join("");

  const generatedLabel = now.toLocaleString();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Task Management dashboard report</title>
  <style>
    @page { size: A4; margin: 16mm 13mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #1E293B;
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      font-size: 12px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      border-bottom: 2px solid #E75246;
      padding-bottom: 10px;
      margin-bottom: 16px;
    }
    .header h1 {
      margin: 0;
      font-size: 20px;
      color: #0F172A;
    }
    .header p {
      margin: 3px 0 0;
      color: #64748B;
      font-size: 11px;
    }
    .meta-right {
      text-align: right;
      color: #64748B;
      font-size: 11px;
      flex-shrink: 0;
    }
    .kpi-grid {
      display: flex;
      gap: 10px;
      margin-bottom: 16px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kpi-card {
      flex: 1;
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 10px 12px;
      background: #F8FAFC;
    }
    .kpi-label {
      font-size: 10px;
      color: #64748B;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      font-weight: 600;
    }
    .kpi-value {
      font-size: 21px;
      font-weight: 700;
      margin-top: 3px;
      color: #0F172A;
    }
    .kpi-sub {
      font-size: 10px;
      color: #64748B;
      margin-top: 2px;
    }
    .two-col {
      display: flex;
      gap: 12px;
      margin-bottom: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .panel {
      flex: 1;
      min-width: 0;
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 12px 14px;
      background: #FFFFFF;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .full-panel {
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 12px 14px;
      background: #FFFFFF;
      margin-bottom: 16px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    h2 {
      font-size: 13px;
      margin: 0 0 8px;
      color: #0F172A;
    }
    .chart-subtitle {
      font-size: 10.5px;
      color: #64748B;
      margin: -4px 0 8px;
    }
    .chart-svg {
      display: block;
      width: 100%;
      max-width: 100%;
      height: auto;
    }
    .chart-empty {
      font-size: 11px;
      color: #64748B;
      padding: 20px 8px;
      text-align: center;
    }
    .section {
      margin-bottom: 16px;
    }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #E2E8F0;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      background: #F1F5F9;
      color: #334155;
      text-align: left;
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      padding: 8px 10px;
      border-bottom: 1px solid #E2E8F0;
    }
    td {
      padding: 7px 10px;
      border-bottom: 1px solid #E2E8F0;
      vertical-align: middle;
      font-size: 11.5px;
    }
    tr:nth-child(even) td {
      background: #FAFCFF;
    }
    .title-cell {
      font-weight: 600;
      color: #0F172A;
    }
    .badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 10px;
      font-size: 10.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .overdue-text {
      color: #DC2626;
      font-weight: 600;
    }
    .empty-cell {
      text-align: center;
      color: #64748B;
      padding: 18px;
    }
    @media screen and (max-width: 560px) {
      body { padding: 12px; }
      .header { flex-direction: column; align-items: flex-start; }
      .meta-right { text-align: left; }
      .kpi-grid { flex-wrap: wrap; }
      .kpi-card { flex: 1 1 calc(50% - 6px); }
      .two-col { flex-direction: column; }
    }
    @media print {
      .table-wrap { overflow: visible; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Task Management dashboard</h1>
      <p>Summary analytics, visual charts, and task breakdown report</p>
    </div>
    <div class="meta-right">
      <div>Generated: ${escapeHtml(generatedLabel)}</div>
      <div>Total Tasks: ${totalCount}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Total tasks</div>
      <div class="kpi-value">${totalCount}</div>
      <div class="kpi-sub">All workspace tasks</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Completed</div>
      <div class="kpi-value" style="color:#16A34A;">${completedCount}</div>
      <div class="kpi-sub">${completionPct}% completion rate</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Incomplete</div>
      <div class="kpi-value" style="color:#2563EB;">${incompleteList.length}</div>
      <div class="kpi-sub">Active &amp; pending</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Overdue</div>
      <div class="kpi-value" style="color:#DC2626;">${overdueList.length}</div>
      <div class="kpi-sub">Past due date</div>
    </div>
  </div>

  <div class="two-col">
    <div class="panel">
      <h2>Tasks by status</h2>
      <p class="chart-subtitle">Column bar chart across workflow stages</p>
      ${statusBarChartSvg}
    </div>
    <div class="panel">
      <h2>Task completion overview</h2>
      <p class="chart-subtitle">Completed vs. incomplete proportion</p>
      ${completionDonutSvg}
    </div>
  </div>

  <div class="two-col">
    <div class="panel">
      <h2>Tasks by priority</h2>
      <p class="chart-subtitle">Distribution across priority levels</p>
      ${priorityBarChartSvg}
    </div>
    <div class="panel">
      <h2>Tasks by category</h2>
      <p class="chart-subtitle">Top categories by task volume</p>
      ${categoryBarChartSvg}
    </div>
  </div>

  <div class="full-panel">
    <h2>Task Completion Over Time (Last 14 Days)</h2>
    <p class="chart-subtitle">Cumulative total tasks vs. completed tasks</p>
    ${completionTrendSvg}
  </div>

  <div class="section">
    <h2>Task Details (${totalCount})</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width:32%;">Task</th>
            <th style="width:14%;">Status</th>
            <th style="width:12%;">Priority</th>
            <th style="width:16%;">Category</th>
            <th style="width:16%;">Due date</th>
            <th style="width:10%;">Progress</th>
          </tr>
        </thead>
        <tbody>
          ${taskRowsHtml}
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>`;
}

export async function shareDashboardPdf(taskArray: TaskItem[]): Promise<void> {
  const html = buildDashboardPdfHtml(taskArray);
  //Web platform using window.print() or Expo Print
  if (Platform.OS === "web" && typeof window !== "undefined") {
    const printWin = window.open("", "_blank", "width=900,height=700");
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => {
        printWin.print();
      }, 250);
      return;
    }
    await Print.printAsync({ html });
    return;
  }
  //Mobile platforms (iOS/Android) using Expo Print and Share
  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await isAvailableAsync();

  if (canShare) {
    await shareAsync(uri, {
      UTI: ".pdf",
      mimeType: "application/pdf",
      dialogTitle: "Share dashboard PDF",
    });
    return;
  }

  await Print.printAsync({ html });
}

export const printDashboardPdf = shareDashboardPdf;
