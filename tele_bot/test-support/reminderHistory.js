// In-memory stand-in for the backend reminder history (task 14), with the same
// rule as the database primary key: one claim per bill per day. Share one
// instance between scheduler objects to simulate a restart against the same
// backend.
export function memoryReminderHistory({ failClaims = false, failReleases = false } = {}) {
  const claimed = new Set();
  const calls = [];
  return {
    claimed,
    calls,
    async claim(id, day, daysLeft) {
      calls.push(["claim", id, day, daysLeft]);
      if (failClaims) throw Object.assign(new Error("Disposable backend unavailable"), { status: 503 });
      const key = `${id}|${day}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
    async release(id, day) {
      calls.push(["release", id, day]);
      if (failReleases) throw Object.assign(new Error("Disposable backend unavailable"), { status: 503 });
      claimed.delete(`${id}|${day}`);
    },
  };
}
