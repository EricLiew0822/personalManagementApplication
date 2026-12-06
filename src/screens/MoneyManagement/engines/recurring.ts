// Date maths for recurring income / bills
import {
  Frequency,
  RecurringItem,
  addDays,
  monthlyDate,
  parseDate,
  toDateStr,
} from "../hooks/moneyShared";

// First matching date on or after fromDate
export function firstDueOnOrAfter(
  frequency: Frequency,
  dayOfMonth: number,
  dayOfWeek: number,
  fromDate: string,
): string {
  const d = parseDate(fromDate);
  if (frequency === "monthly") {
    const thisMonth = monthlyDate(d.getFullYear(), d.getMonth(), dayOfMonth);
    if (thisMonth >= fromDate) return thisMonth;
    return monthlyDate(d.getFullYear(), d.getMonth() + 1, dayOfMonth);
  }
  if (frequency === "weekly") {
    const diff = (dayOfWeek - d.getDay() + 7) % 7;
    d.setDate(d.getDate() + diff);
    return toDateStr(d);
  }
  return fromDate; // once
}

// Next due date after this one (null for "once")
export function nextOccurrence(
  item: Pick<RecurringItem, "frequency" | "dayOfMonth" | "dayOfWeek">,
  current: string,
): string | null {
  if (item.frequency === "once") return null;
  if (item.frequency === "weekly") return addDays(current, 7);
  const d = parseDate(current);
  // Re-clamp with dayOfMonth so a 31st item goes 1/31 → 2/28 → 3/31
  return monthlyDate(d.getFullYear(), d.getMonth() + 1, item.dayOfMonth);
}

// All due dates within [from, to] (counting from nextDueDate)
export function occurrencesBetween(
  item: RecurringItem,
  from: string,
  to: string,
): string[] {
  const result: string[] = [];
  let date: string | null = item.nextDueDate;
  let guard = 0;
  while (date && date <= to && guard < 400) {
    guard++;
    if (item.endDate && date > item.endDate) break;
    if (date >= from) result.push(date);
    date = nextOccurrence(item, date);
  }
  return result;
}

export function describeSchedule(item: RecurringItem): string {
  if (item.frequency === "monthly") {
    const n = item.dayOfMonth;
    const suffix =
      n % 10 === 1 && n !== 11
        ? "st"
        : n % 10 === 2 && n !== 12
          ? "nd"
          : n % 10 === 3 && n !== 13
            ? "rd"
            : "th";
    return `Monthly on the ${n}${suffix}`;
  }
  if (item.frequency === "weekly") {
    return `Weekly on ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][item.dayOfWeek] ?? "?"}`;
  }
  return "Once";
}
