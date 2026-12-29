// Pure text helpers, shared by the pages and the tests.

const LINK = /https?:\/\/[^\s<>"']+/gi;

/** Drops punctuation that ends the sentence, not the address. */
function trimLink(url) {
  for (;;) {
    const last = url.at(-1);
    const closes = last === ")" && url.split("(").length <= url.split(")").length - 1;
    if (!".,!?;:".includes(last) && !closes) return url;
    url = url.slice(0, -1);
  }
}

function isWebLink(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return (protocol === "http:" || protocol === "https:") && hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Splits chat text into plain runs and web links, in order:
 * "see https://a.example." -> [{ text: "see " }, { url: "https://a.example" }, { text: "." }]
 * Only http and https addresses become links.
 */
export function linkParts(text) {
  const parts = [];
  let plain = "";
  let at = 0;
  for (const match of text.matchAll(LINK)) {
    const url = trimLink(match[0]);
    if (!isWebLink(url)) continue;
    plain += text.slice(at, match.index);
    if (plain) parts.push({ text: plain });
    plain = "";
    parts.push({ url });
    at = match.index + url.length;
  }
  plain += text.slice(at);
  if (plain) parts.push({ text: plain });
  return parts;
}

/**
 * How long ago `at` was, in the largest unit that fits: "just now",
 * "1 min ago", "3 hours ago", "2 days ago", "5 months ago", "1 year ago".
 * It measures time that has passed, so it reads the same in every timezone.
 */
export function ago(at, now = Date.now()) {
  const some = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  const mins = Math.floor((now - at) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return some(mins, "min");
  const hours = Math.floor(mins / 60);
  if (hours < 24) return some(hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 30) return some(days, "day");
  if (days < 365) return some(Math.min(11, Math.floor(days / 30.44) || 1), "month");
  return some(Math.floor(days / 365.25) || 1, "year");
}
