import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, linkParts } from "../site/js/text.js";

test("plain text is one run", () => {
  assert.deepEqual(linkParts("what a goal"), [{ text: "what a goal" }]);
  assert.deepEqual(linkParts(""), []);
});

test("a link in the middle of a sentence", () => {
  assert.deepEqual(linkParts("watch https://example.com/clip?id=1 now"), [
    { text: "watch " },
    { url: "https://example.com/clip?id=1" },
    { text: " now" },
  ]);
});

test("punctuation after a link is not part of it", () => {
  assert.deepEqual(linkParts("see https://example.com/a."), [{ text: "see " }, { url: "https://example.com/a" }, { text: "." }]);
  assert.deepEqual(linkParts("(https://example.com/a)"), [{ text: "(" }, { url: "https://example.com/a" }, { text: ")" }]);
  assert.deepEqual(linkParts("really https://example.com?!"), [{ text: "really " }, { url: "https://example.com" }, { text: "?!" }]);
});

test("brackets inside an address are kept", () => {
  assert.deepEqual(linkParts("https://example.com/wiki/Icing_(hockey)"), [{ url: "https://example.com/wiki/Icing_(hockey)" }]);
});

test("several links", () => {
  assert.deepEqual(linkParts("http://a.example and https://b.example"), [
    { url: "http://a.example" },
    { text: " and " },
    { url: "https://b.example" },
  ]);
});

test("only web addresses become links", () => {
  for (const text of ["javascript:alert(1)", "data:text/html,hi", "ftp://example.com/x", "https://", "example.com"])
    assert.deepEqual(linkParts(text), [{ text }]);
});

test("how long ago, in the largest unit that fits", () => {
  const now = Date.UTC(2026, 11, 29, 12);
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  const cases = [
    [0, "just now"], [59_000, "just now"], [-5 * min, "just now"],
    [min, "1 min ago"], [59 * min, "59 mins ago"],
    [hour, "1 hour ago"], [17 * hour, "17 hours ago"], [23 * hour + 59 * min, "23 hours ago"],
    [day, "1 day ago"], [29 * day, "29 days ago"],
    [30 * day, "1 month ago"], [61 * day, "2 months ago"], [364 * day, "11 months ago"],
    [365 * day, "1 year ago"], [800 * day, "2 years ago"], [4000 * day, "10 years ago"],
  ];
  for (const [passed, text] of cases) assert.equal(ago(now - passed, now), text, String(passed));
});
