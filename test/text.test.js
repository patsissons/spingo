import assert from "node:assert/strict";
import { test } from "node:test";
import { linkParts } from "../site/js/text.js";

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
