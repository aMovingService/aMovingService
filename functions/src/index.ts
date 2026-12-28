import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { createHash } from "node:crypto";
import Stripe from "stripe";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { DEPOSIT_CENTS, processDueRefunds, queueRefund, wakeRefund } from "./booking-refunds.js";

initializeApp();

const REGION = "us-west2";
const SITE_URL = "https://amovingservice.com";
const HOURLY_RATE_CENTS = 12_500;
const INITIAL_ADMIN_EMAIL = "w3develops@gmail.com";
const stripeSecret = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");
const db = getFirestore();

type CheckoutInput = { bookingId?: unknown };
type ReviewInput = { uid?: unknown; bookingId?: unknown; decision?: unknown; confirmRefund?: unknown };
type AccountRole = "admin" | "employee" | "customer";

function stripeClient(secret: string) {
  return new Stripe(secret);
}

function bookingRef(uid: string, bookingId: string) {
  return db.collection("customers").doc(uid).collection("bookingRequests").doc(bookingId);
}

async function createStaffNotification(id: string, title: string, message: string) {
  const reference = db.collection("staffNotifications").doc(id);
  if ((await reference.get()).exists) return;
  await reference.set(staffNotificationData(title, message));
}

function staffNotificationData(title: string, message: string) {
  return {
    schemaVersion: 1,
    title,
    message,
    createdAt: FieldValue.serverTimestamp()
  };
}

function checkoutIntegrationIdentifier(bookingId: string) {
  const suffix = Array.from(
    createHash("sha256").update(bookingId).digest().subarray(0, 8),
    (byte) => String.fromCharCode(97 + (byte % 26))
  ).join("");
  return `a_moving_service_${suffix}`;
}

function verifiedEmail(request: { auth?: { token: Record<string, unknown>; uid: string } }) {
  return request.auth?.token.email_verified === true && typeof request.auth.token.email === "string";
}

function isStaff(request: { auth?: { token: Record<string, unknown>; uid: string } }) {
  return verifiedEmail(request) && request.auth?.token.staff === true;
}

function storedRole(customClaims: Record<string, unknown> | undefined): AccountRole {
  if (customClaims?.role === "admin" || customClaims?.role === "employee") return customClaims.role;
  // Preserve previously issued staff access while migrating to named roles.
  return customClaims?.staff === true ? "employee" : "customer";
}

async function recordAccount(user: Awaited<ReturnType<ReturnType<typeof getAuth>["getUser"]>>, role: AccountRole) {
  const reference = db.collection("accountProfiles").doc(user.uid);
  const existing = await reference.get();
  await reference.set({
    schemaVersion: 1,
    uid: user.uid,
    email: user.email?.toLowerCase() ?? null,
    displayName: user.displayName ?? null,
    role,
    emailVerified: user.emailVerified,
    updatedAt: FieldValue.serverTimestamp(),
    ...(existing.exists ? {} : { createdAt: FieldValue.serverTimestamp() })
  }, { merge: true });
}

// This runs after every successful website login. It creates a server-owned
// Firestore account record for real users and grants elevated roles only to an
// approved identity or to a role that a trusted admin process issued earlier.
export const bootstrapAccountAccess = onCall({ region: REGION }, async (request) => {
  if (!request.auth || !verifiedEmail(request)) {
    throw new HttpsError("unauthenticated", "Sign in with a verified email address first.");
  }

  const user = await getAuth().getUser(request.auth.uid);
  const email = user.email?.toLowerCase();
  if (!email || !user.emailVerified) {
    throw new HttpsError("permission-denied", "This account has not completed email verification.");
  }

  const role = email === INITIAL_ADMIN_EMAIL ? "admin" : storedRole(user.customClaims);
  if (role !== "customer") {
    await getAuth().setCustomUserClaims(user.uid, {
      ...user.customClaims,
      role,
      staff: true
    });
  }

  await recordAccount(user, role);
  return { role, staff: role !== "customer" };
});

// Retained for existing signed-in staff sessions while the website moves to
// the unified login flow above. New traffic uses bootstrapAccountAccess.
export const bootstrapStaffAccess = onCall({ region: REGION }, async (request) => {
  if (!request.auth || !verifiedEmail(request)) {
    throw new HttpsError("unauthenticated", "Sign in with a verified email address first.");
  }

  const email = (request.auth.token.email as string).toLowerCase();
  if (email !== INITIAL_ADMIN_EMAIL) {
    throw new HttpsError("permission-denied", "This account is not approved for staff access.");
  }

  const user = await getAuth().getUser(request.auth.uid);
  if (user.email?.toLowerCase() !== INITIAL_ADMIN_EMAIL || !user.emailVerified) {
    throw new HttpsError("permission-denied", "This account has not completed email verification.");
  }

  await getAuth().setCustomUserClaims(user.uid, { ...user.customClaims, role: "admin", staff: true });
  await recordAccount(user, "admin");
  return { role: "admin", staff: true };
});

// Each customer gets at most QUOTE_ALERT_LIMIT staff alerts (dashboard + email)
// per rolling 24 hours, so one account can't flood staff. Extra quotes are still
// saved for staff to see; the first extra one per day leaves a single
// "limit reached" alert. Keyed by quote ID, so a retried event never counts twice.
// quoteAlertThrottle/{uid} is server-only (default-deny in firestore.rules).
export const QUOTE_ALERT_LIMIT = 5;
const QUOTE_ALERT_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function claimQuoteAlert(uid: string, quoteId: string, now = Date.now()): Promise<"alert" | "first_over_limit" | "over_limit"> {
  const reference = db.collection("quoteAlertThrottle").doc(uid);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const recent: Record<string, number> = {};
    for (const [id, at] of Object.entries((snapshot.get("alerted") ?? {}) as Record<string, unknown>)) {
      if (typeof at === "number" && now - at < QUOTE_ALERT_WINDOW_MS) recent[id] = at;
    }
    if (quoteId in recent) return "alert";
    if (Object.keys(recent).length < QUOTE_ALERT_LIMIT) {
      recent[quoteId] = now;
      transaction.set(reference, { alerted: recent, updatedAt: FieldValue.serverTimestamp() });
      return "alert";
    }
    const lastOver = snapshot.get("limitAlertAt");
    const first = !(typeof lastOver === "number" && now - lastOver < QUOTE_ALERT_WINDOW_MS);
    transaction.set(reference, {
      alerted: recent, suppressed: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp(),
      ...(first ? { limitAlertAt: now } : {})
    }, { merge: true });
    return first ? "first_over_limit" : "over_limit";
  });
}

// The alert deliberately excludes customer contact and move details. Those
// remain in the restricted customer records that staff can open when needed.
export const notifyStaffOfNewQuote = onDocumentCreated(
  { region: REGION, retry: true, document: "customers/{uid}/quotes/{quoteId}" },
  async (event) => {
    const { uid, quoteId } = event.params;
    const claim = await claimQuoteAlert(uid, quoteId);
    if (claim !== "alert") {
      if (claim === "first_over_limit") {
        await createStaffNotification(`quote-limit-${uid}-${quoteId}`, "Quote alert limit reached",
          `One customer sent more than ${QUOTE_ALERT_LIMIT} quote requests in 24 hours. Further requests are saved but won't alert staff until the next day.`);
      }
      return;
    }
    const title = "New quote request";
    const message = "A customer requested a planning call. Review the customer workspace for details.";
    const id = `quote-${uid}-${quoteId}`;
    if (process.env.STAFF_QUOTE_EMAIL_ENABLED !== "true") {
      await createStaffNotification(id, title, message);
      return;
    }

    const recipient = process.env.STAFF_QUOTE_EMAIL_TO?.trim();
    if (recipient !== "contact@amovingservice.com") {
      throw new Error("A single staff quote recipient must be configured.");
    }
    const key = createHash("sha256").update(event.document).digest("hex");
    const alert = db.collection("staffNotifications").doc(id);
    const email = db.collection("emailOutbox").doc(key);
    await db.runTransaction(async transaction => {
      const [existingAlert, existingEmail] = await transaction.getAll(alert, email);
      const now = FieldValue.serverTimestamp();
      if (!existingAlert.exists) transaction.create(alert, { schemaVersion: 1, title, message, createdAt: now });
      if (!existingEmail.exists) transaction.create(email, {
        business: "amovingservice", category: "staff_quote", template: "new_quote",
        to: recipient, status: "pending", createdAt: now, nextAttemptAt: now
      });
    });
  }
);

export const reviewBookingAvailability = onCall({ region: REGION }, async (request) => {
  if (!request.auth || !isStaff(request)) {
    throw new HttpsError("permission-denied", "Staff access is required.");
  }

  const { uid, bookingId, decision } = (request.data ?? {}) as ReviewInput;
  if (
    typeof uid !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
    typeof bookingId !== "string" ||
    !/^[A-Za-z0-9_-]{20,128}$/.test(bookingId) ||
    (decision !== "approved" && decision !== "declined")
  ) {
    throw new HttpsError("invalid-argument", "A valid booking and availability decision are required.");
  }

  const reviewer = request.auth.uid;
  const reference = bookingRef(uid, bookingId);
  const decline = decision === "declined";
  if (decline && request.data.confirmRefund !== true) {
    throw new HttpsError("failed-precondition", "Refresh the staff page and confirm the $250 refund.");
  }
  const status = decline ? "availability_declined" : "confirmed";
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(reference);
    const booking = snapshot.data();
    if (booking?.ownerUid === uid && booking.status === status && booking.availabilityDecision === decision &&
        (!decline || booking.refundStatus)) {
      return { status, refundStatus: booking.refundStatus ?? null };
    }
    if (!booking || booking.ownerUid !== uid || booking.status !== "pending_availability_approval" ||
        booking.paymentStatus !== "paid" || booking.refundStatus) {
      throw new HttpsError("failed-precondition", "Only paid bookings awaiting approval can be reviewed.");
    }
    if (decline) queueRefund(tx, snapshot);
    tx.update(reference, {
      status, availabilityDecision: decision,
      availabilityReviewedByUid: reviewer,
      availabilityReviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      ...(decline ? { refundStatus: "queued" } : {})
    });
    return { status, refundStatus: decline ? "queued" : null };
  });
});

export const processBookingRefunds = onSchedule({
  region: REGION, schedule: "every 5 minutes", maxInstances: 1,
  timeoutSeconds: 240, secrets: [stripeSecret]
}, async () => {
  await processDueRefunds(db, new Stripe(stripeSecret.value(), { timeout: 10_000, maxNetworkRetries: 0 }));
});

export const createCheckoutSession = onCall(
  { region: REGION, secrets: [stripeSecret] },
  async (request) => {
    if (!request.auth || !verifiedEmail(request)) {
      throw new HttpsError("unauthenticated", "Verify your email before paying a booking deposit.");
    }

    const { bookingId } = (request.data ?? {}) as CheckoutInput;
    if (typeof bookingId !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(bookingId)) {
      throw new HttpsError("invalid-argument", "A valid booking request is required.");
    }

    const reference = bookingRef(request.auth.uid, bookingId);
    const snapshot = await reference.get();
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "That booking request was not found.");
    }

    const booking = snapshot.data();
    if (
      !booking ||
      booking.ownerUid !== request.auth.uid ||
      booking.status !== "awaiting_payment" ||
      booking.paymentStatus !== "unpaid" ||
      booking.depositCents !== DEPOSIT_CENTS ||
      booking.hourlyRateCents !== HOURLY_RATE_CENTS
    ) {
      throw new HttpsError("failed-precondition", "That booking request is not eligible for checkout.");
    }

    const stripe = stripeClient(stripeSecret.value());
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        integration_identifier: checkoutIntegrationIdentifier(bookingId),
        customer_email: request.auth.token.email as string,
        client_reference_id: bookingId,
        success_url: `${SITE_URL}/account?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${SITE_URL}/account?checkout=cancelled`,
        metadata: {
          bookingId,
          firebaseUid: request.auth.uid,
          bookingPolicy: "pending_availability_approval"
        },
        payment_intent_data: {
          metadata: {
            bookingId,
            firebaseUid: request.auth.uid,
            bookingPolicy: "pending_availability_approval"
          }
        },
        line_items: [
          {
            price_data: {
              currency: "usd",
              product_data: {
                name: "Two-hour moving labor deposit",
                description: "Labor only at $125/hour with a two-hour minimum. You provide the truck and driver. Deposit is credited to the final bill."
              },
              unit_amount: DEPOSIT_CENTS
            },
            quantity: 1
          }
        ]
      },
      { idempotencyKey: `booking-checkout-${bookingId}` }
    );

    if (!session.url) {
      throw new HttpsError("internal", "Stripe did not return a secure checkout URL.");
    }

    await reference.update({
      checkoutSessionId: session.id,
      checkoutCreatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    return { checkoutUrl: session.url };
  }
);

export const stripeWebhook = onRequest(
  { region: REGION, secrets: [stripeSecret, stripeWebhookSecret] },
  async (request, response) => {
    if (request.method !== "POST") {
      response.status(405).send("Method not allowed");
      return;
    }

    const signature = request.header("stripe-signature");
    if (!signature) {
      response.status(400).send("Missing Stripe signature");
      return;
    }

    let event: Stripe.Event;
    try {
      event = stripeClient(stripeSecret.value()).webhooks.constructEvent(
        request.rawBody,
        signature,
        stripeWebhookSecret.value()
      );
    } catch {
      response.status(400).send("Invalid Stripe signature");
      return;
    }

    if (await wakeRefund(db, event)) {
      response.status(200).send("OK");
      return;
    }

    const session = event.data.object as Stripe.Checkout.Session;
    const bookingId = session.metadata?.bookingId;
    const firebaseUid = session.metadata?.firebaseUid;
    const paid = (event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded") && session.payment_status === "paid";
    const failed = event.type === "checkout.session.async_payment_failed";
    const expired = event.type === "checkout.session.expired";
    if (!bookingId || !firebaseUid || !(paid || failed || expired)) {
      response.status(200).send("Ignored");
      return;
    }

    const reference = bookingRef(firebaseUid, bookingId);
    await db.runTransaction(async transaction => {
      const booking = (await transaction.get(reference)).data();
      if (!booking || booking.checkoutSessionId !== session.id) return;

      const awaitingPayment = booking.status === "awaiting_payment" && booking.paymentStatus === "unpaid";
      if (!paid) {
        if (!awaitingPayment) return;
        transaction.update(reference, {
          status: failed ? "payment_failed" : "payment_expired",
          paymentStatus: failed ? "failed" : "expired",
          ...(failed ? { stripeCheckoutSessionId: session.id } : {}),
          stripeEventId: event.id,
          updatedAt: FieldValue.serverTimestamp()
        });
        return;
      }

      // A late success can resolve a failed payment, but cannot reopen a staff decision.
      const canMarkPaid = awaitingPayment ||
        (booking.status === "payment_failed" && booking.paymentStatus === "failed") ||
        (booking.status === "payment_expired" && booking.paymentStatus === "expired");
      const awaitingStaff = booking.status === "pending_availability_approval" && booking.paymentStatus === "paid";
      if (!canMarkPaid && !awaitingStaff) return;

      const alert = db.collection("staffNotifications").doc(`booking-paid-${firebaseUid}-${bookingId}`);
      const existingAlert = await transaction.get(alert);
      if (canMarkPaid) {
        const now = FieldValue.serverTimestamp();
        transaction.update(reference, {
          status: "pending_availability_approval",
          paymentStatus: "paid",
          stripeCheckoutSessionId: session.id,
          stripePaymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : null,
          stripeEventId: event.id,
          paidAt: now,
          updatedAt: now
        });
      }
      if (!existingAlert.exists) {
        transaction.create(alert, staffNotificationData(
          "Deposit paid — availability review needed",
          "A paid booking is awaiting your availability decision."
        ));
        // Always queued: the email worker holds it while staff email is switched off.
        const queuedAt = FieldValue.serverTimestamp();
        transaction.set(db.collection("emailOutbox").doc(createHash("sha256").update(reference.path).digest("hex")), {
          business: "amovingservice", category: "staff_booking", template: "deposit_paid",
          to: "contact@amovingservice.com", status: "pending", createdAt: queuedAt, nextAttemptAt: queuedAt
        });
      }
    });

    response.status(200).send("OK");
  }
);

export { processQuoteEmailQueue, quoteEmailFeedback } from "./quote-email-functions.js";
export { staffEstimate } from "./staff-estimates.js";
