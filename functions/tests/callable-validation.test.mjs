import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";

assert.match(process.env.GCLOUD_PROJECT ?? "", /^demo-/);
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(127\.0\.0\.1|localhost):\d+$/);
const { createCheckoutSession, reviewBookingAvailability } = await import("../lib/index.js");

const auth = { uid: "test-customer", token: { email: "customer@example.test", email_verified: true } };
const staff = { ...auth, token: { ...auth.token, staff: true } };
const bookingId = "a".repeat(20);
const review = { uid: auth.uid, bookingId, decision: "approved" };

function rejectsWith(handler, input, code) {
  return assert.rejects(() => handler(input), (error) => {
    assert.equal(error.code, code);
    assert.doesNotMatch(error.message, /example\.test|customers\/|test-customer/);
    return true;
  });
}

test("callables reject unauthorized callers before looking at their data", async () => {
  await rejectsWith(createCheckoutSession.run, { data: null }, "unauthenticated");
  await rejectsWith(createCheckoutSession.run, { auth: { ...auth, token: { email_verified: false } } }, "unauthenticated");
  await rejectsWith(reviewBookingAvailability.run, { auth, data: review }, "permission-denied");
});

const invalidId = fc.oneof(
  fc.constantFrom(null, undefined, {}, [], 123, "a".repeat(129)),
  fc.string({ maxLength: 19 }),
  fc.string({ maxLength: 80 }).map((value) => "not/an-id/" + value)
);

test("checkout rejects absent data and malformed IDs without reaching Stripe", async () => {
  for (const data of [null, undefined, 0, true, [], "booking"]) {
    await rejectsWith(createCheckoutSession.run, { auth, data }, "invalid-argument");
  }
  await fc.assert(fc.asyncProperty(invalidId, (id) =>
    rejectsWith(createCheckoutSession.run, { auth, data: { bookingId: id } }, "invalid-argument")
  ), { seed: 3213, numRuns: 60 });
  await rejectsWith(createCheckoutSession.run, { auth, data: { bookingId } }, "not-found");
});

test("staff review rejects malformed fields and checks the booking state", async () => {
  for (const data of [null, undefined, 0, true, [], "booking", { ...review, uid: "a".repeat(129) }]) {
    await rejectsWith(reviewBookingAvailability.run, { auth: staff, data }, "invalid-argument");
  }
  await fc.assert(fc.asyncProperty(invalidId, fc.boolean(), (id, testUid) =>
    rejectsWith(reviewBookingAvailability.run, {
      auth: staff, data: testUid ? { ...review, uid: "/" + id } : { ...review, bookingId: id },
    }, "invalid-argument")
  ), { seed: 3214, numRuns: 60 });
  await fc.assert(fc.asyncProperty(fc.string({ maxLength: 30 }), (decision) =>
    rejectsWith(reviewBookingAvailability.run, {
      auth: staff, data: { ...review, decision: "invalid:" + decision },
    }, "invalid-argument")
  ), { seed: 3215, numRuns: 40 });
  await rejectsWith(reviewBookingAvailability.run, { auth: staff, data: review }, "failed-precondition");
});
