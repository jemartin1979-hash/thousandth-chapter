// Device-local, calendar-day greeting. No account, network or database access.
const claiming = new Set();
export function christmasGreetingKey(date = new Date()) {
  return date.getMonth() === 11 && date.getDate() === 25
    ? "ttc.holiday.christmas.shown." + date.getFullYear()
    : null;
}
export async function claimChristmasGreeting(storage, date = new Date()) {
  const key = christmasGreetingKey(date);
  if (!key || claiming.has(key)) return false;
  claiming.add(key);
  try {
    if (await storage.getItem(key) !== null) return false;
    // Persist before presentation: restart or force-close cannot show it again.
    await storage.setItem(key, "1");
    return true;
  } catch {
    // If local storage cannot guarantee a one-time greeting, skip it.
    return false;
  } finally {
    claiming.delete(key);
  }
}
export function untilNextLocalDay(date = new Date()) {
  return Math.max(1000, new Date(date.getFullYear(), date.getMonth(), date.getDate()+1, 0, 0, 1).getTime()-date.getTime());
}
