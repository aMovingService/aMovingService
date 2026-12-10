import assert from "node:assert/strict";
import test from "node:test";
import { getFirestore } from "firebase-admin/firestore";
import { staffEstimate } from "../lib/index.js";

assert.match(process.env.GCLOUD_PROJECT ?? "", /^demo-/);
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(127\.0\.0\.1|localhost):\d+$/);

test("verified staff can resume drafts and only one concurrent edit saves", async () => {
  const path = "customers/estimate-qa/quotes/synthetic-staff-estimate";
  const auth = { uid: "employee-qa", token: { staff: true, email_verified: true } };
  const draft = {
    called: true, accessReviewed: true, inventoryReviewed: true, scopeReviewed: true,
    hours: 3.5, scope: "Move household boxes", notes: "Private note",
  };
  await getFirestore().doc(path).set({
    fullName: "Synthetic Customer", origin: "Oakland", destination: "Berkeley",
    email: "customer@example.test", moveDate: new Date("2030-02-01T12:00:00Z"),
  });
  for (const token of [{}, { staff: true, email_verified: false }]) {
    await assert.rejects(staffEstimate.run({ auth: { ...auth, token }, data: { path } }), { code: "permission-denied" });
  }
  await assert.rejects(staffEstimate.run({ auth, data: { path, version: 0, fields: { ...draft, hours: 1 } } }), { code: "invalid-argument" });
  const before = await staffEstimate.run({ auth, data: { path } });
  assert.equal(before.draft, null);
  assert.equal(before.quote.fullName, "Synthetic Customer");
  const saves = await Promise.allSettled([1, 2].map(() =>
    staffEstimate.run({ auth, data: { path, fields: draft, version: 0 } })
  ));
  assert.equal(saves.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(saves.find((item) => item.status === "rejected").reason.code, "aborted");
  const after = await staffEstimate.run({ auth, data: { path } });
  assert.deepEqual(after.draft, draft);
  assert.equal(after.version, 1);
  assert.deepEqual((await staffEstimate.run({ auth, data: { list: true } })).drafts, [{ path, name: "Synthetic Customer" }]);
});
