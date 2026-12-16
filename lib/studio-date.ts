// CMS can return Unix seconds (including decimal strings), JS milliseconds or ISO dates.
// Use UTC on both sides of hydration and label instants explicitly.
const day = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "short",
  day: "numeric",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
export function studioDate(input: unknown, withTime = false, empty = "—") {
  if (typeof input !== "number" && typeof input !== "string") return empty;
  const value = String(input).trim();
  if (!value) return empty;
  let date: Date;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    const numeric = Number(value);
    date = new Date(
      Math.abs(numeric) < 100_000_000_000 ? numeric * 1000 : numeric,
    );
  } else if (/^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d.*)?$/.test(value)) {
    const utc = value.length > 10 && !/(Z|[+-]\d\d:?\d\d)$/i.test(value);
    date = new Date(value.replace(" ", "T") + (utc ? "Z" : ""));
  } else return empty;
  if (!Number.isFinite(date.valueOf())) return empty;
  return (
    day.format(date) + (withTime ? " · " + clock.format(date) + " UTC" : "")
  );
}
