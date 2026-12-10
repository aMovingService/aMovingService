import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

function checkedFields(value: unknown) {
  if (!value || typeof value !== "object") throw new HttpsError("invalid-argument", "Provide a call worksheet.");
  const { called, accessReviewed, inventoryReviewed, scopeReviewed, hours, scope, notes } = value as Record<string, unknown>;
  if (typeof called !== "boolean" || typeof accessReviewed !== "boolean" ||
    typeof inventoryReviewed !== "boolean" || typeof scopeReviewed !== "boolean" ||
    (hours !== null && (typeof hours !== "number" || !Number.isInteger(hours * 4) || hours < 2 || hours > 100)) ||
    typeof scope !== "string" || scope.length > 1200 || typeof notes !== "string" || notes.length > 2000) {
    throw new HttpsError("invalid-argument", "Check the worksheet fields and estimated hours.");
  }
  return { called, accessReviewed, inventoryReviewed, scopeReviewed, hours, scope: scope.trim(), notes: notes.trim() };
}

export const staffEstimate = onCall({ region: "us-west2" }, async (request) => {
  const { auth } = request;
  if (!auth || auth.token.email_verified !== true || auth.token.staff !== true) {
    throw new HttpsError("permission-denied", "Verified staff access is required.");
  }
  const { path, fields, version } = request.data ?? {};
  const db = getFirestore();
  if (request.data?.list === true) {
    const recent = await db.collection("staffEstimateWorksheets").orderBy("updatedAt", "desc").limit(50).get();
    return { drafts: recent.docs.map((doc) => ({ path: doc.get("quotePath"), name: doc.get("customerName") })) };
  }
  if (typeof path !== "string" || !/^customers\/[\w-]{1,128}\/quotes\/[\w-]{1,128}$/.test(path)) {
    throw new HttpsError("invalid-argument", "Choose a valid quote request.");
  }
  const quote = db.doc(path);
  const draft = db.collection("staffEstimateWorksheets").doc(path.split("/").filter((_, index) => index % 2 === 1).join("."));
  if (fields === undefined) {
    const [quoteSnapshot, snapshot] = await db.getAll(quote, draft);
    if (!quoteSnapshot.exists) throw new HttpsError("not-found", "The original quote is unavailable.");
    const result = snapshot.data();
    const { fullName, email, phone, origin, destination, moveSize, moveDate, preferredCallWindow } = quoteSnapshot.data()!;
    return { quote: { fullName, email, phone, origin, destination, moveSize, preferredCallWindow, moveDate: moveDate?.toDate?.().toISOString() ?? null }, draft: result ? checkedFields(result) : null, version: result?.version ?? 0 };
  }
  if (!Number.isSafeInteger(version) || version < 0) throw new HttpsError("invalid-argument", "Reload this worksheet.");
  const next = checkedFields(fields);
  return db.runTransaction(async (transaction) => {
    const [quoteSnapshot, snapshot] = await transaction.getAll(quote, draft);
    if (!quoteSnapshot.exists) throw new HttpsError("not-found", "The original quote is unavailable.");
    if ((snapshot.get("version") ?? 0) !== version) {
      throw new HttpsError("aborted", "Another staff member updated this worksheet. Reopen it before saving.");
    }
    transaction.set(draft, {
      ...next, version: version + 1, updatedAt: FieldValue.serverTimestamp(),
      updatedBy: auth.uid, quotePath: path, customerName: quoteSnapshot.get("fullName") ?? "Quote request",
    });
    return { version: version + 1 };
  });
});
