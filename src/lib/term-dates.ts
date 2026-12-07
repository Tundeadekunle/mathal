// Shared helpers for Term Vacation Date, Resumption Date, and School Opened Days

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LONG_DATE_RE = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/;

/**
 * Formats an ISO date ("2026-01-12") into a readable display string ("January 12, 2026")
 * without timezone drift. Already-formatted strings are returned trimmed as-is.
 */
export function formatTermDateDisplay(value?: string | null): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed) return "";

  const isoMatch = trimmed.match(ISO_DATE_RE);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const utcDate = new Date(Date.UTC(year, month - 1, day));
      return utcDate.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      });
    }
  }

  return trimmed;
}

/**
 * Converts a display date ("January 12, 2026") or ISO date ("2026-01-12")
 * into the "YYYY-MM-DD" format expected by <input type="date" />.
 */
export function toDateInputValue(value?: string | null): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed) return "";

  if (ISO_DATE_RE.test(trimmed)) {
    return trimmed;
  }

  const longMatch = trimmed.match(LONG_DATE_RE);
  if (longMatch) {
    const monthIdx = MONTHS.indexOf(longMatch[1].toLowerCase());
    const day = Number(longMatch[2]);
    const year = Number(longMatch[3]);
    if (monthIdx >= 0 && day >= 1 && day <= 31 && year >= 1900) {
      return `${String(year).padStart(4, "0")}-${String(monthIdx + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = parsed.getMonth() + 1;
    const d = parsed.getDate();
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  return "";
}
