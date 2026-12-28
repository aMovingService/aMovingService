import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import Stripe from 'stripe';
import { reviewBookingAvailability, stripeWebhook } from '../lib/index.js';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(localhost|127\.0\.0\.1):\d+$/);
assert.match(process.env.GCLOUD_PROJECT ?? '', /^demo-/);

const secret = 'whsec_local_booking_fixture';
const key = 'sk_test_local_booking_fixture';
process.env.STRIPE_WEBHOOK_SECRET = secret;
process.env.STRIPE_SECRET_KEY = key;
const stripe = new Stripe(key);
const db = getFirestore();
const uid = 'synthetic-booking-customer';

function fixture() {
  const bookingId = randomUUID().replaceAll('-', '');
  const sessionId = 'cs_test_' + bookingId;
  const notificationId = `booking-paid-${uid}-${bookingId}`;
  const booking = db.doc(`customers/${uid}/bookingRequests/${bookingId}`);
  return {
    bookingId,
    sessionId,
    booking,
    email: db.doc(`emailOutbox/${createHash('sha256').update(`customers/${uid}/bookingRequests/${bookingId}`).digest('hex')}`),
    notification: db.doc(`staffNotifications/${notificationId}`),
    notifications: db.collection('staffNotifications').orderBy(FieldPath.documentId())
      .startAt(notificationId).endAt(notificationId + '\uf8ff'),
    create: () => booking.create({ ownerUid: uid, depositCents: 25000, status: 'awaiting_payment', paymentStatus: 'unpaid', checkoutSessionId: sessionId }),
  };
}

function checkoutEvent(booking, type, paymentStatus, sessionId = booking.sessionId) {
  return {
    id: 'evt_test_' + randomUUID(),
    type: 'checkout.session.' + type,
    data: { object: {
      id: sessionId,
      object: 'checkout.session',
      metadata: { bookingId: booking.bookingId, firebaseUid: uid },
      payment_status: paymentStatus,
      payment_intent: 'pi_test_' + booking.bookingId,
    } },
  };
}

async function deliver(event) {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const headers = { 'stripe-signature': signature };
  let status;
  await stripeWebhook({ method: 'POST', rawBody: Buffer.from(payload), headers, header: name => headers[name] }, {
    status(code) { status = code; return this; },
    send() {},
  });
  assert.equal(status, 200);
}

test('concurrent payment notifications create one alert and preserve staff approval', async () => {
  const booking = fixture();
  await booking.create();
  const payment = checkoutEvent(booking, 'completed', 'paid');
  await Promise.all([deliver(payment), deliver(payment)]);

  const paid = (await booking.booking.get()).data();
  assert.equal(paid.status, 'pending_availability_approval');
  assert.equal(paid.paymentStatus, 'paid');
  assert.equal(paid.stripeEventId, payment.id);
  const alert = await booking.notification.get();
  assert.equal(alert.get('title'), 'Deposit paid — availability review needed');
  assert.equal((await booking.notifications.get()).size, 1);
  const email = await booking.email.get();
  assert.deepEqual([email.get('template'), email.get('to'), email.get('status')], ['deposit_paid', 'contact@amovingservice.com', 'pending']);

  await reviewBookingAvailability.run({
    auth: { uid: 'synthetic-staff', token: { email: 'staff@example.test', email_verified: true, staff: true } },
    data: { uid, bookingId: booking.bookingId, decision: 'approved' },
  });
  const approved = await booking.booking.get();
  await deliver(payment);
  await deliver(checkoutEvent(booking, 'async_payment_succeeded', 'paid'));
  await deliver(checkoutEvent(booking, 'async_payment_failed', 'unpaid'));
  await deliver(checkoutEvent(booking, 'expired', 'unpaid'));

  const afterRetries = await booking.booking.get();
  assert.equal(afterRetries.get('status'), 'confirmed');
  assert.equal(afterRetries.get('paymentStatus'), 'paid');
  assert.ok(afterRetries.updateTime.isEqual(approved.updateTime));
  assert.equal((await booking.notifications.get()).size, 1);
  assert.ok((await booking.notification.get()).updateTime.isEqual(alert.updateTime));
  assert.ok((await booking.email.get()).updateTime.isEqual(email.updateTime));
});

test('delayed payment can complete after a failure and preserves a staff decline', async () => {
  const booking = fixture();
  await booking.create();
  await deliver(checkoutEvent(booking, 'completed', 'unpaid'));
  assert.equal((await booking.booking.get()).get('status'), 'awaiting_payment');

  await deliver(checkoutEvent(booking, 'async_payment_failed', 'unpaid'));
  assert.equal((await booking.booking.get()).get('paymentStatus'), 'failed');
  assert.equal((await booking.email.get()).exists, false);
  const payment = checkoutEvent(booking, 'async_payment_succeeded', 'paid');
  await deliver(payment);
  assert.equal((await booking.booking.get()).get('status'), 'pending_availability_approval');

  await reviewBookingAvailability.run({
    auth: { uid: 'synthetic-staff', token: { email: 'staff@example.test', email_verified: true, staff: true } },
    data: { uid, bookingId: booking.bookingId, decision: 'declined', confirmRefund: true },
  });
  await deliver(payment);
  const final = await booking.booking.get();
  assert.equal(final.get('status'), 'availability_declined');
  assert.equal(final.get('paymentStatus'), 'paid');
  assert.equal((await booking.notifications.get()).size, 1);
});

test('only the stored Checkout Session can update an existing booking', async () => {
  const booking = fixture();
  await deliver(checkoutEvent(booking, 'completed', 'paid'));
  assert.equal((await booking.booking.get()).exists, false);

  await booking.create();
  await deliver(checkoutEvent(booking, 'completed', 'paid', 'cs_test_unrelated'));
  assert.equal((await booking.booking.get()).get('status'), 'awaiting_payment');
  assert.equal((await booking.notifications.get()).size, 0);

  await deliver(checkoutEvent(booking, 'expired', 'unpaid'));
  assert.equal((await booking.booking.get()).get('status'), 'payment_expired');
  assert.equal((await booking.booking.get()).get('paymentStatus'), 'expired');
});

test('a retry restores a missing notification from an older paid booking', async () => {
  const booking = fixture();
  const payment = checkoutEvent(booking, 'completed', 'paid');
  await booking.booking.create({
    status: 'pending_availability_approval',
    paymentStatus: 'paid',
    checkoutSessionId: booking.sessionId,
    stripeCheckoutSessionId: booking.sessionId,
    stripeEventId: payment.id,
  });
  const before = await booking.booking.get();
  await deliver(payment);
  assert.ok((await booking.booking.get()).updateTime.isEqual(before.updateTime));
  assert.equal((await booking.notifications.get()).size, 1);
});
