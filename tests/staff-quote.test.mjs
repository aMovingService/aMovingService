import assert from "node:assert/strict";
import { test } from "node:test";
import { quotePathForAlert } from "../src/staff-quote.ts";

const quoteId = "AbcDE1234567890FGhij";

test("finds the saved quote behind an existing notification", () => {
  assert.equal(quotePathForAlert(`quote-owner${"-with-hyphens"}-${quoteId}`),
    `customers/owner-with-hyphens/quotes/${quoteId}`);
});

test("ignores booking, malformed, and unsafe references", () => {
  for (const id of [`booking-owner-${quoteId}`, "quote-owner-short",
    `quote-owner/other-${quoteId}`, `quote-..-${quoteId}`, `quote--${quoteId}`]) {
    assert.equal(quotePathForAlert(id), null);
  }
});
