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
