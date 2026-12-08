import assert from "node:assert/strict";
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
