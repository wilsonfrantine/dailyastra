export const APOD_MIN_DATE = '1995-06-16';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatIsoDateUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function parseIsoDateUtc(dateStr: string): Date | null {
  const match = DATE_PATTERN.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed;
}

/**
 * NASA APOD publishes daily around midnight US Eastern Time (America/New_York).
 * Falls back cleanly to local calendar date if Intl timezone formatting fails.
 */
export function getTodayApodDate(now: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      const candidate = `${year}-${month}-${day}`;
      if (parseIsoDateUtc(candidate)) return candidate;
    }
  } catch {
    // Fallback below
  }
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function isValidApodDate(
  dateStr: string,
  maxDate: string = getTodayApodDate(),
): boolean {
  const parsed = parseIsoDateUtc(dateStr);
  if (!parsed) return false;
  return dateStr >= APOD_MIN_DATE && dateStr <= maxDate;
}

export function shiftApodDate(
  dateStr: string,
  deltaDays: number,
  maxDate: string = getTodayApodDate(),
): string | null {
  const parsed = parseIsoDateUtc(dateStr);
  if (!parsed) return null;
  parsed.setUTCDate(parsed.getUTCDate() + deltaDays);
  const next = formatIsoDateUtc(parsed);
  if (next < APOD_MIN_DATE || next > maxDate) return null;
  return next;
}

export function randomApodDate(
  maxDate: string = getTodayApodDate(),
  rng: () => number = Math.random,
): string {
  const min = parseIsoDateUtc(APOD_MIN_DATE);
  const max = parseIsoDateUtc(maxDate);
  if (!min || !max || max.getTime() < min.getTime()) {
    return APOD_MIN_DATE;
  }
  const dayMs = 86_400_000;
  const totalDays = Math.floor((max.getTime() - min.getTime()) / dayMs);
  const offset = Math.floor(rng() * (totalDays + 1));
  const picked = new Date(min.getTime() + offset * dayMs);
  return formatIsoDateUtc(picked);
}

export function formatDatePtBr(dateStr: string): string {
  const parsed = parseIsoDateUtc(dateStr);
  if (!parsed) return dateStr;
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return dateStr;
  }
}

export function formatDateTimePtBr(isoString: string | null): string {
  if (!isoString) return 'Nunca';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return isoString;
  }
}

export function getOfficialApodPageUrl(dateStr?: string): string {
  if (dateStr && DATE_PATTERN.test(dateStr)) {
    const yy = dateStr.slice(2, 4);
    const mm = dateStr.slice(5, 7);
    const dd = dateStr.slice(8, 10);
    return `https://apod.nasa.gov/apod/ap${yy}${mm}${dd}.html`;
  }
  return 'https://apod.nasa.gov/apod/astropix.html';
}
