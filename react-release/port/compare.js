// Compare decoded private records. Never return credentials, cover data or field values.
function equal(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
function summary(data) {
  return {
    books: data.books.length,
    readings: data.books.reduce(
      (n, b) => n + (Array.isArray(b.readings) ? b.readings.length : 0),
      0,
    ),
    years: Object.keys(data.years || {}).length,
  };
}
function compare(local, cloud) {
  const rows = new Map(local.books.map((b) => [b.id, b]));
  const changes = [];
  let matched = 0;
  for (const b of cloud.books) {
    const copy = rows.get(b.id);
    rows.delete(b.id);
    if (!copy) changes.push({ title: b.title, kind: "Cloud only" });
    else if (!equal(copy, b)) {
      const fields = [
        ...new Set([...Object.keys(copy), ...Object.keys(b)]),
      ].filter((k) => !equal(copy[k], b[k]));
      changes.push({ title: copy.title, kind: "Different", fields });
    } else matched++;
  }
  for (const b of rows.values())
    changes.push({ title: b.title, kind: "Device only" });
  return {
    local: summary(local),
    cloud: summary(cloud),
    matched,
    changes,
    settings: equal(local.settings, cloud.settings),
    years: equal(local.years || {}, cloud.years || {}),
    alerts: equal(local.alerts || {}, cloud.alerts || {}),
  };
}
module.exports = { compare };
