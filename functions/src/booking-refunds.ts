import { FieldValue, Timestamp, type DocumentReference, type DocumentSnapshot, type Firestore, type Transaction } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import type Stripe from "stripe";

export const DEPOSIT_CENTS = 25_000;
const MAX_ATTEMPTS = 5;
const interval = 5 * 60_000;
type RefundState = "queued" | "pending" | "succeeded" | "needs_review";
type Outcome = { state: RefundState; refundId?: string; reason?: string };
type RefundClient = Pick<Stripe, "paymentIntents" | "refunds">;

function alertFor(booking: DocumentReference, state: RefundState, reason?: string) {
  const label = "Booking " + booking.id;
  const messages = {
    queued: ["Deposit refund queued", "The $250 refund is queued."],
    pending: ["Deposit refund pending", "Stripe is processing the $250 refund."],
    succeeded: ["Deposit refunded", "Stripe confirmed the $250 refund."],
    needs_review: ["Check deposit in Stripe", reason + " Check the payment before taking further action."]
  };
  const [title, message] = messages[state];
  return {
    schemaVersion: 1, title, message: label + " · " + message,
    refundOpen: state !== "succeeded", createdAt: FieldValue.serverTimestamp()
  };
}

function alertRef(booking: DocumentReference) {
  return booking.firestore.doc("staffNotifications/booking-refund-" + booking.parent.parent!.id + "." + booking.id);
}

// Only a newly confirmed staff decline can create a job. Existing decisions,
// customer cancellations and Stripe webhooks cannot initiate a refund.
export function queueRefund(tx: Transaction, snapshot: DocumentSnapshot) {
  const booking = snapshot.ref;
  const paymentId = snapshot.get("stripePaymentIntentId");
  if (typeof paymentId !== "string" || !/^pi_[a-zA-Z0-9_]+$/.test(paymentId) ||
      !snapshot.get("checkoutSessionId") || snapshot.get("checkoutSessionId") !== snapshot.get("stripeCheckoutSessionId") ||
      snapshot.get("depositCents") !== DEPOSIT_CENTS) {
    throw new HttpsError("failed-precondition", "Verify this deposit in Stripe before declining.");
  }
  tx.create(booking.firestore.doc("bookingRefunds/" + paymentId), {
    booking, state: "queued", attempts: 0, nextAttemptAt: FieldValue.serverTimestamp()
  });
  tx.set(alertRef(booking), alertFor(booking, "queued"));
}

// Signed events only wake up existing jobs for reconciliation. Fetching current
// Stripe state keeps replayed and out-of-order events from reporting false success.
export async function wakeRefund(db: Firestore, event: Stripe.Event) {
  if (!["refund.created", "refund.updated", "refund.failed", "charge.refunded", "charge.refund.updated"].includes(event.type)) return false;
  const object = event.data.object as Stripe.Charge | Stripe.Refund;
  const id = typeof object.payment_intent === "string" ? object.payment_intent : object.payment_intent?.id;
  if (id && /^pi_[a-zA-Z0-9_]+$/.test(id)) {
    const ref = db.doc("bookingRefunds/" + id);
    await db.runTransaction(async tx => {
      const job = await tx.get(ref);
      if (!job.exists || job.get("lastEventId") === event.id) return;
      tx.update(ref, { nextAttemptAt: FieldValue.serverTimestamp(), lastEventId: event.id });
    });
  }
  return true;
}

async function reconcile(job: DocumentSnapshot, stripe: RefundClient): Promise<Outcome> {
  const booking: DocumentReference = job.get("booking");
  const snapshot = await booking.get();
  const uid = booking.parent.parent!.id;
  const paymentId = job.id;
  if (snapshot.get("status") !== "availability_declined" || snapshot.get("availabilityDecision") !== "declined" ||
      snapshot.get("ownerUid") !== uid || snapshot.get("stripePaymentIntentId") !== paymentId ||
      snapshot.get("depositCents") !== DEPOSIT_CENTS || snapshot.get("refundStatus") !== job.get("state")) {
    return { state: "needs_review", reason: "Booking details changed." };
  }
  const intent = await stripe.paymentIntents.retrieve(paymentId);
  if (intent.id !== paymentId || intent.status !== "succeeded" || intent.currency !== "usd" ||
      intent.amount_received !== DEPOSIT_CENTS || intent.metadata.firebaseUid !== uid || intent.metadata.bookingId !== booking.id) {
    return { state: "needs_review", reason: "Payment details do not match." };
  }

  // Check for manual refunds and lost responses even after the idempotency
  // window. Never top up a partial refund or automatically replace a failed one.
  const existing = await stripe.refunds.list({ payment_intent: paymentId, limit: 2 });
  if (existing.has_more || existing.data.length > 1) {
    return { state: "needs_review", reason: "Multiple refunds found." };
  }
  let refund = existing.data[0];
  if (!refund) {
    if (job.get("state") !== "queued" || snapshot.get("paymentStatus") !== "paid" || snapshot.get("stripeRefundId")) {
      return { state: "needs_review", reason: "No matching refund found." };
    }
    refund = await stripe.refunds.create({
      payment_intent: paymentId, amount: DEPOSIT_CENTS,
      metadata: { bookingId: booking.id, cause: "availability_declined" }
    }, { idempotencyKey: "ams-availability-decline-" + paymentId });
  }
  if (refund.payment_intent !== paymentId || refund.amount !== DEPOSIT_CENTS || refund.currency !== "usd") {
    return { state: "needs_review", reason: "Refund details do not match." };
  }
  if (refund.status === "succeeded" || refund.status === "pending") {
    return { state: refund.status, refundId: refund.id };
  }
  return { state: "needs_review", refundId: refund.id, reason: "Stripe needs attention." };
}

export async function processRefund(job: DocumentSnapshot, stripe: RefundClient) {
  const booking: DocumentReference = job.get("booking");
  const attempts = job.get("attempts") + 1;
  let outcome: Outcome;
  try {
    outcome = await reconcile(job, stripe);
  } catch {
    // An interrupted response may have created a Stripe refund. Always
    // reconcile before retrying and never store Stripe errors in user data.
    outcome = attempts < MAX_ATTEMPTS && ["queued", "pending"].includes(job.get("state"))
      ? { state: job.get("state") }
      : { state: "needs_review", reason: "Could not verify the refund." };
  }
  const { state, reason, refundId } = outcome;
  const retry = state === "queued" || state === "pending";
  await job.ref.firestore.runTransaction(async tx => {
    const [current, move] = await tx.getAll(job.ref, booking);
    if (!current.updateTime?.isEqual(job.updateTime!)) return;
    const changed = state !== job.get("state") || reason !== job.get("reason");
    tx.update(job.ref, {
      state, attempts: refundId ? 0 : attempts, reason: reason ?? FieldValue.delete(),
      nextAttemptAt: retry ? Timestamp.fromMillis(Date.now() + interval * (refundId ? 6 : attempts)) : FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp()
    });
    if (!changed) return;
    tx.set(alertRef(booking), alertFor(booking, state, reason));
    if (move.get("stripePaymentIntentId") !== job.id || move.get("status") !== "availability_declined") return;
    tx.update(booking, {
      refundStatus: state, updatedAt: FieldValue.serverTimestamp(),
      ...(refundId ? { stripeRefundId: refundId } : {}),
      ...(state === "succeeded"
        ? { paymentStatus: "refunded", refundedAt: FieldValue.serverTimestamp() }
        : move.get("paymentStatus") === "refunded"
          ? { paymentStatus: "refund_unverified", refundedAt: FieldValue.delete() }
          : {})
    });
  });
}

export async function processDueRefunds(db: Firestore, stripe: RefundClient) {
  const due = await db.collection("bookingRefunds").where("nextAttemptAt", "<=", Timestamp.now())
    .orderBy("nextAttemptAt").limit(20).get();
  for (const job of due.docs) await processRefund(job, stripe);
}
