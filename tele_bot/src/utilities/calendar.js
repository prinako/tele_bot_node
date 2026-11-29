export const REMINDER_TIMEZONE = "America/Belem";
// Daily reminders run at this hour (Belem), via cron and startup catch-up.
export const REMINDER_HOUR = 9;
const belemDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: REMINDER_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const belemHourFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: REMINDER_TIMEZONE, hour: "2-digit", hourCycle: "h23",
});

/** Today's calendar date in Belem as "YYYY-MM-DD" (the reminder history key). */
export function belemTodayIso(now) {
  return belemDate.format(now); // en-CA formats as YYYY-MM-DD
}

/** The current hour (0-23) in Belem. */
export function belemHour(now) {
  return Number(belemHourFormat.formatToParts(now).find((part) => part.type === "hour").value);
}

function ordinal(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.getTime() / 86400000;
}

export function dueDateOrdinal(value) {
  if (typeof value !== "string") return null;
  const brazilian = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (brazilian) return ordinal(Number(brazilian[3]), Number(brazilian[2]), Number(brazilian[1]));
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) return ordinal(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  return null;
}

export function belemToday(now) {
  const parts = Object.fromEntries(belemDate.formatToParts(now).map(part => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

export function belemTodayOrdinal(now) {
  const { year, month, day } = belemToday(now);
  return ordinal(year, month, day);
}

// A month earlier than the current Belem month refers to next year's occurrence.
// The current month stays in this year; callers offer only its remaining days.
export function nextDueYear(month, today) {
  return month < today.month ? today.year + 1 : today.year;
}
