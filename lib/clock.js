export const ANNOUNCEMENT_TIME_ZONE = "America/Los_Angeles";

const clockFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: ANNOUNCEMENT_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
  timeZoneName: "short"
});
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: ANNOUNCEMENT_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric"
});
const offsetFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: ANNOUNCEMENT_TIME_ZONE,
  timeZoneName: "shortOffset"
});

// Visual time bands in Pacific civil time, not astronomical sunrise/sunset.
function skyForClock(hour12, period) {
  const hour = Number(hour12) % 12 + (period === "PM" ? 12 : 0);
  if (hour >= 5 && hour < 11) return { phase: "morning", label: "早晨" };
  if (hour >= 11 && hour < 17) return { phase: "day", label: hour < 14 ? "中午" : "下午" };
  if (hour >= 17 && hour < 20) return { phase: "evening", label: "傍晚" };
  return { phase: "night", label: "夜间" };
}

export function formatAnnouncementClock(value) {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(
    clockFormatter.formatToParts(date).map(({ type, value }) => [type, value])
  );
  const offset = offsetFormatter.formatToParts(date)
    .find(({ type }) => type === "timeZoneName").value.replace("GMT", "UTC");
  const sky = skyForClock(parts.hour, parts.dayPeriod);
  return {
    sky,
    time: `${parts.hour}:${parts.minute}`,
    seconds: parts.second,
    period: parts.dayPeriod,
    zone: parts.timeZoneName,
    offset,
    date: dateFormatter.format(date),
    iso: date.toISOString(),
    accessible: `美国太平洋时间 ${sky.label} ${dateFormatter.format(date)}, ${parts.hour}:${parts.minute}:${parts.second} ${parts.dayPeriod} ${parts.timeZoneName}`
  };
}
