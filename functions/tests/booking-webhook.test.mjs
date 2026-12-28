import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import Stripe from 'stripe';
import { processRefund } from '../lib/booking-refunds.js';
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

const staff = { uid: 'verified-staff', token: { email: 'staff@example.test', email_verified: true, staff: true } };

async function paidBooking() {
  const f = fixture();
  await f.create();
  await deliver(checkoutEvent(f, 'completed', 'paid'));
  const paymentId = 'pi_test_' + f.bookingId;
  const job = db.doc('bookingRefunds/' + paymentId);
  const review = (decision = 'declined', confirmRefund = true) => reviewBookingAvailability.run({
    auth: staff, data: { uid, bookingId: f.bookingId, decision, confirmRefund }
  });
  const intent = {
    id: paymentId, currency: 'usd', status: 'succeeded', amount_received: 25000,
    metadata: { firebaseUid: uid, bookingId: f.bookingId }
  };
  const refund = {
    id: 're_test_' + f.bookingId, amount: 25000, currency: 'usd', payment_intent: paymentId, status: 'succeeded'
  };
  const existing = [];
  const calls = [];
  const client = {
    paymentIntents: { retrieve: async () => intent },
    refunds: {
      list: async ({ payment_intent }) => {
        assert.equal(payment_intent, paymentId);
        return { data: existing, has_more: false };
      },
      create: async (params, options) => {
        calls.push({ params, options });
        existing.push(refund);
        return refund;
      }
    }
  };
  return { ...f, review, job, paymentId, client, intent, refund, existing, calls,
    work: async () => processRefund(await job.get(), client),
    alert: db.doc('staffNotifications/booking-refund-' + uid + '.' + f.bookingId) };
}

test('a decline requires explicit confirmation, a matching owner and a verified deposit', async () => {
  const f = await paidBooking();
  await assert.rejects(f.review('declined', false), { code: 'failed-precondition' });
  for (const mutation of [{ ownerUid: 'other' }, { depositCents: 100 }, { stripePaymentIntentId: null },
    { paymentStatus: 'unpaid' }, { stripeCheckoutSessionId: 'cs_other' }]) {
    const original = (await f.booking.get()).data();
    await f.booking.update(mutation);
    await assert.rejects(f.review(), { code: 'failed-precondition' });
    await f.booking.set(original);
  }
  assert.equal((await f.job.get()).exists, false);
  await f.review('approved');
  await assert.rejects(f.review(), { code: 'failed-precondition' });
  assert.equal((await f.job.get()).exists, false);
});

test('competing staff decisions are serialized, and only a decline can queue a refund', async () => {
  const f = await paidBooking();
  const results = await Promise.allSettled([f.review(), f.review('approved')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const decision = (await f.booking.get()).get('availabilityDecision');
  assert.equal((await f.job.get()).exists, decision === 'declined');
});

test('duplicate declines, lost Stripe response and delayed events produce one full refund', async () => {
  const f = await paidBooking();
  await Promise.all([f.review(), f.review()]);
  assert.equal((await f.booking.get()).get('refundStatus'), 'queued');
  const create = f.client.refunds.create;
  f.client.refunds.create = async (...args) => { await create(...args); throw Error('response lost'); };
  await f.work();
  assert.equal((await f.job.get()).get('attempts'), 1);
  assert.equal((await f.booking.get()).get('paymentStatus'), 'paid');
  await f.work();
  const after = await f.booking.get();
  assert.equal(after.get('paymentStatus'), 'refunded');
  assert.equal(after.get('stripeRefundId'), f.refund.id);
  assert.equal((await f.alert.get()).get('refundOpen'), false);
  assert.equal((await f.job.get()).get('nextAttemptAt'), undefined);
  await f.review();
  await deliver(checkoutEvent(f, 'completed', 'paid'));
  assert.ok((await f.booking.get()).updateTime.isEqual(after.updateTime));
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].params.amount, 25000);
  assert.equal(f.calls[0].params.payment_intent, f.paymentId);
  assert.equal(f.calls[0].options.idempotencyKey, 'ams-availability-decline-' + f.paymentId);
});

test('signed refund events reconcile pending refunds without trusting stale events or creating jobs', async () => {
  const f = await paidBooking();
  const event = { id: 'evt_refund_' + f.bookingId, type: 'charge.refunded', data: { object: { payment_intent: f.paymentId } } };
  await deliver(event);
  assert.equal((await f.job.get()).exists, false);
  await f.review();
  f.refund.status = 'pending';
  await f.work();
  const pending = await f.job.get();
  assert.equal(pending.get('state'), 'pending');
  assert.equal((await f.booking.get()).get('paymentStatus'), 'paid');
  await deliver(event);
  const woken = await f.job.get();
  assert.ok(woken.get('nextAttemptAt').toMillis() < pending.get('nextAttemptAt').toMillis());
  await deliver(event);
  assert.ok(woken.updateTime.isEqual((await f.job.get()).updateTime));
  f.refund.status = 'succeeded';
  await f.work();
  await processRefund(pending, f.client);
  assert.equal((await f.booking.get()).get('refundStatus'), 'succeeded');
  f.refund.status = 'failed';
  await deliver({ id: 'evt_failure_' + f.bookingId, type: 'refund.failed', data: { object: f.refund } });
  await f.work();
  const failed = await f.booking.get();
  assert.equal(failed.get('refundStatus'), 'needs_review');
  assert.equal(failed.get('paymentStatus'), 'refund_unverified');
  assert.equal(failed.get('refundedAt'), undefined);
  assert.equal((await f.alert.get()).get('refundOpen'), true);
  assert.equal(f.calls.length, 1);
});

test('partial, multiple, failed and mismatched payments are flagged without further money movement', async () => {
  for (const scenario of ['partial', 'multiple', 'failed', 'wrong owner', 'wrong amount', 'currency']) {
    const f = await paidBooking();
    await f.review();
    if (scenario === 'partial') f.existing.push({ ...f.refund, amount: 2000 });
    if (scenario === 'multiple') f.existing.push(f.refund, f.refund);
    if (scenario === 'failed') f.existing.push({ ...f.refund, status: 'failed' });
    if (scenario === 'wrong owner') f.intent.metadata.firebaseUid = 'other';
    if (scenario === 'wrong amount') f.intent.amount_received = 10000;
    if (scenario === 'currency') f.intent.currency = 'cad';
    await f.work();
    assert.equal((await f.booking.get()).get('refundStatus'), 'needs_review', scenario);
    assert.equal((await f.alert.get()).get('refundOpen'), true);
    assert.equal(f.calls.length, 0);
  }
});

test('persistent Stripe errors stop after five attempts and a manual refund can resolve the alert', async () => {
  const f = await paidBooking();
  await f.review();
  const retrieve = f.client.paymentIntents.retrieve;
  f.client.paymentIntents.retrieve = async () => { throw Error('offline'); };
  for (let attempt = 0; attempt < 5; attempt++) await f.work();
  assert.equal((await f.job.get()).get('nextAttemptAt'), undefined);
  assert.equal((await f.booking.get()).get('refundStatus'), 'needs_review');
  f.client.paymentIntents.retrieve = retrieve;
  f.existing.push(f.refund);
  await deliver({ id: 'evt_' + f.bookingId, type: 'refund.updated', data: { object: f.refund } });
  await f.work();
  assert.equal((await f.booking.get()).get('refundStatus'), 'succeeded');
  assert.equal(f.calls.length, 0);
});
