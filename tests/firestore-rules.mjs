import assert from "node:assert/strict";
import fc from "fast-check";
import { initializeApp } from "@firebase/app";
import {
  collectionGroup, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore,
  query, serverTimestamp, setDoc, terminate, updateDoc, where,
} from "@firebase/firestore";

const project = process.env.GCLOUD_PROJECT ?? "";
assert.match(project, /^demo-/);
const host = (process.env.FIRESTORE_EMULATOR_HOST ?? "").match(/^(127\.0\.0\.1|localhost):(\d+)$/);
assert(host, "These checks require a local Firestore emulator.");

const instances = [];
function client(name, claims) {
  const db = getFirestore(initializeApp({ projectId: project }, name));
  connectFirestoreEmulator(db, host[1], Number(host[2]), claims ? { mockUserToken: claims } : {});
  instances.push(db);
  return db;
}

const uid = "test-customer";
const email = "customer@example.test";
const owner = client("owner", { sub: uid, email, email_verified: true });
const other = client("other", { sub: "other-user", email: "other@example.test", email_verified: true });
const staff = client("staff", { sub: "staff-user", email: "staff@example.test", email_verified: true, staff: true });
const unverified = client("unverified", { sub: "unverified-user", email: "staff@example.test", email_verified: false, staff: true });
const unverifiedOwner = client("unverified-owner", { sub: uid, email, email_verified: false });
const guest = client("guest");
const denied = { code: "permission-denied" };
const customerPath = `customers/${uid}`;
const quotePath = `${customerPath}/quotes/request`;
const bookingPath = `${customerPath}/bookingRequests/paid`;
const pending = (db) => getDocs(query(collectionGroup(db, "bookingRequests"), where("status", "==", "pending_availability_approval")));

try {
  const quote = {
    schemaVersion: 1, ownerUid: uid, status: "submitted", fullName: "Test customer", email,
    phone: "5550100000", moveDate: new Date("2030-01-15"), moveSize: "studio",
    origin: "Test pickup", destination: "Test destination", details: "", preferredCallWindow: "morning",
    createdAt: serverTimestamp(), submittedAt: serverTimestamp(),
  };
  await setDoc(doc(owner, quotePath), quote);
  for (const [index, invalid] of [
    { ownerUid: "other-user" }, { email: "other@example.test" }, { status: "confirmed" },
    { details: "x".repeat(4001) }, { origin: "" }, { moveDate: "tomorrow" }, { staff: true },
  ].entries()) {
    await assert.rejects(setDoc(doc(owner, `${quotePath}-invalid-${index}`), { ...quote, ...invalid }), denied);
  }
  for (const db of [owner, staff]) assert((await getDoc(doc(db, quotePath))).exists());
  for (const db of [guest, other, unverified]) await assert.rejects(getDoc(doc(db, quotePath)), denied);
  await assert.rejects(updateDoc(doc(owner, quotePath), { status: "confirmed" }), denied);

  const { preferredCallWindow, submittedAt, ...move } = quote;
  const booking = {
    ...move, arrivalWindow: "morning", paymentStatus: "unpaid", status: "awaiting_payment",
    hourlyRateCents: 12500, depositCents: 25000, updatedAt: serverTimestamp(),
  };
  const bookingDraftPath = `${customerPath}/bookingRequests/draft`;
  await setDoc(doc(owner, bookingDraftPath), booking);
  for (const db of [owner, staff]) assert((await getDoc(doc(db, bookingDraftPath))).exists());
  for (const db of [guest, other, unverified]) await assert.rejects(getDoc(doc(db, bookingDraftPath)), denied);
  await assert.rejects(setDoc(doc(unverifiedOwner, bookingDraftPath + "-unverified"), booking), denied);
  await assert.rejects(updateDoc(doc(owner, bookingDraftPath), { paymentStatus: "paid" }), denied);

  const fields = fc.constantFrom("fullName", "origin", "destination", "phone", "details");
  const limits = { fullName: [1, 120], origin: [1, 160], destination: [1, 160], phone: [7, 32], details: [0, 4000] };
  let variant = 0;
  await fc.assert(fc.asyncProperty(fields, fc.boolean(), fc.boolean(), async (field, forBooking, overLimit) => {
    const [min, max] = limits[field];
    const path = forBooking ? bookingDraftPath : quotePath;
    const data = forBooking ? booking : quote;
    const validLength = overLimit ? max : min;
    await setDoc(doc(owner, path + "-boundary-" + variant++), { ...data, [field]: "x".repeat(validLength) });
    const invalidValue = overLimit ? "x".repeat(max + 1) : min ? "x".repeat(min - 1) : null;
    await assert.rejects(setDoc(doc(owner, path + "-boundary-" + variant++), { ...data, [field]: invalidValue }), denied);
  }), { seed: 3203, numRuns: 24 });

  for (const mutation of [
    { hourlyRateCents: 1 }, { depositCents: 0 }, { paymentStatus: "paid" },
    { refundStatus: "queued" }, { stripePaymentIntentId: "test" }, { arrivalWindow: "overnight" }, { details: {} },
  ]) {
    await assert.rejects(setDoc(doc(owner, bookingDraftPath + "-invalid-" + variant++), { ...booking, ...mutation }), denied);
  }
  const profile = {
    schemaVersion: 1, uid, email, fullName: "Test customer", phone: "5550100000",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  };
  await setDoc(doc(owner, customerPath), profile);
  await assert.rejects(getDoc(doc(other, customerPath)), denied);
  await assert.rejects(updateDoc(doc(owner, customerPath), { staff: true, updatedAt: serverTimestamp() }), denied);
  await assert.rejects(setDoc(doc(owner, "staffNotifications/test"), { title: "test" }), denied);
  await assert.rejects(getDocs(collectionGroup(owner, "staffNotifications")), denied);
  for (const db of [owner, staff]) {
    await assert.rejects(getDoc(doc(db, "bookingRefunds/pi_demo")), denied);
    await assert.rejects(setDoc(doc(db, "bookingRefunds/pi_demo"), { state: "queued" }), denied);
    await assert.rejects(updateDoc(doc(db, bookingDraftPath), { refundStatus: "succeeded" }), denied);
  }
  await assert.rejects(getDoc(doc(owner, "quoteAlertThrottle/" + uid)), denied);
  await assert.rejects(setDoc(doc(owner, "quoteAlertThrottle/" + uid), { alerted: {} }), denied);

  for (const [path, status] of [[bookingPath, "pending_availability_approval"], [bookingPath + "-closed", "confirmed"]]) {
    const response = await fetch(`http://${host[0]}/v1/projects/${project}/databases/(default)/documents/${path}`, {
      method: "PATCH",
      headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { status: { stringValue: status } } }),
    });
    assert.equal(response.status, 200, "Seed emulator fixture");
  }
  assert.equal((await pending(staff)).size, 1);
  for (const db of [guest, owner, other, unverified]) await assert.rejects(pending(db), denied);
  await assert.rejects(getDocs(collectionGroup(staff, "bookingRequests")), denied);
  await assert.rejects(updateDoc(doc(staff, bookingPath), { status: "confirmed" }), denied);
  console.log("Quote validation, private document access, and staff-only booking query passed.");
} finally {
  await Promise.all(instances.map(terminate));
}
