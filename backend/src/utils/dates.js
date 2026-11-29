// Due dates are calendar days in this zone, the same one the bot's reminders use.
const DUE_DATE_TIMEZONE = 'America/Belem';
const belemDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: DUE_DATE_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

function parseDueDate(value) {
    const text = String(value ?? '');
    const brazilianDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (brazilianDate) {
        const [, day, month, year] = brazilianDate;
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }

    return text;
}

/**
 * A due date ("D/M/YYYY", "DD/MM/YYYY" or "YYYY-MM-DD") as "YYYY-MM-DD", or
 * null when it is malformed or not a real calendar day (e.g. 31/02/2026).
 * Parsed as plain text, never through a timezone, so it cannot shift a day.
 */
function dueDateToIso(value) {
    if (typeof value !== 'string') return null;
    const iso = parseDueDate(value.trim());
    const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const [year, month, day] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    return real ? iso : null;
}

/** Today's calendar date in America/Belem as "YYYY-MM-DD". */
function belemTodayIso(now = new Date()) {
    return belemDate.format(now); // en-CA formats as YYYY-MM-DD
}

export {
    belemTodayIso,
    DUE_DATE_TIMEZONE,
    dueDateToIso,
    parseDueDate,
};
