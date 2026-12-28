# A Moving Service

The public site for A Moving Service, built with React, Vite, Firebase
Authentication, Cloud Firestore, and Firebase Hosting.

## What is live

- Marketing site: Firebase Hosting serves the static React build.
- Customer accounts: email/password Authentication supports private customer
  profiles, quote/call requests, and booking requests.
- Staff shell: /admin uses Google sign-in. Firestore access requires a
  server-issued staff: true custom claim and a verified email.
- Firestore: Standard edition in us-west2 (Los Angeles), with client access
  closed by default and protected lead rules.

Customer quote requests require a Firebase account and are private to that
customer and staff with the server-issued staff claim. Browser-created booking
requests remain `awaiting_payment`; a browser may never mark a deposit paid.

## Local development

1. Use Node 22 or later. Firebase Functions deploy on Node 22.
2. Copy .env.example to .env, then fill in the public Firebase Web App
   identifiers and only owner-approved business contact values.
3. Install packages and run the app:

    npm install
    npm run dev

Run the production checks with:

    npm run check
    npm run build

## Deploy

The Firebase project alias is configured in .firebaserc. Build before
deploying:

    npm run build
    npx -y firebase-tools@latest deploy --only firestore,auth,hosting

### Release checks

Pull requests and pushes to main run the build, the Functions dependency audit,
and local Firebase emulator checks. The browser test checks the homepage with
JavaScript disabled, follows the booking link, and verifies the signed-out staff
screen. The Firestore and Functions tests use a demo project and test data.

After release, run **Verify production release** from GitHub Actions or run
`node scripts/check-release.mjs https://amovingservice.com`. To compare the
deployed homepage and assets byte for byte, build the release commit using the
production Firebase web configuration first and append `--compare-build`.
With an authorized gcloud session, append `--compare-rules` to compare the
live Firestore rules with the same checkout.
In the signed-in staff dashboard, open the existing test quote and check that
the pending bookings panel loads. This smoke check requires no new lead or
payment.

The site publishes its Markdown alternate at `/llms.txt`. The homepage
serves HTML for all Accept headers. For the Agent Readiness follow-up, run an
unlisted scan of the public homepage and share only the summary in issue #8.
The site maintainer should confirm the reporting inbox and renew
`public/.well-known/security.txt` before its recorded expiry.

The deployed rules live in firestore.rules. A future trusted intake service
must validate all lead fields, rate-limit requests, perform bot protection, and
write via the Firebase Admin SDK. It must not add a public Firestore rule.

## Staff access

Signing in with Google does not grant lead access by itself. A privileged local
Admin SDK workflow must explicitly set the Firebase Auth custom claim
staff: true for a verified staff user, then the user must refresh their ID
token. Service-account credentials must never be committed.

## Stripe deposits

The pricing policy is $125 per hour in total for two helpers, with a $250
two-hour booking deposit. The deposit is credited to the final bill and is refundable with 48+ hours'
notice for customer cancellations. A staff decline for lack of availability
returns the entire deposit, regardless of the requested move date.

The booking flow creates a fixed-price $250 Stripe Checkout Session on the
server after the customer has verified their email. Its Stripe metadata contains
the Firebase UID and booking ID; the browser cannot declare a booking paid.
The signed Stripe webhook updates a successfully paid booking to
`pending_availability_approval`. A paid deposit is never an automatic booking
confirmation.

Do not put Stripe secret keys into a Vite variable, `.env`, or source control.
The server uses Firebase Functions secrets named `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`. Firebase Functions requires the project to be on the
Blaze plan. After that approved upgrade, set secrets interactively in a trusted
terminal, deploy Functions, create a live Stripe webhook endpoint for the
deployed function URL, and then set the endpoint's signing secret. The webhook
endpoint must receive `checkout.session.completed`,
`checkout.session.async_payment_succeeded`,
`checkout.session.async_payment_failed`, and `checkout.session.expired` events.
Also subscribe the same endpoint to `refund.created`, `refund.updated`,
`refund.failed`, `charge.refunded` and `charge.refund.updated`.

### Availability refunds

Deploy `stripeWebhook` and `processBookingRefunds` first, then
`reviewBookingAvailability`, then Hosting. Check the Stripe key has permission
to read PaymentIntents and list and create refunds. Verify the scheduled job
and sandbox payment before enabling production. An old staff tab must refresh
before declining. No backfill is performed.

The callable atomically records a confirmed decline and a server-only
`bookingRefunds/{paymentIntentId}` job. The worker checks due jobs every five
minutes, verifies the payment and lists existing refunds before submitting a
full refund with a stable idempotency key. Pending refunds are checked every
30 minutes. Signed events reschedule existing jobs for verification, never
create jobs. Unrelated payments and historical declines stay untouched.

Check **Open deposit refunds** on the staff bookings page. For an exception,
find the PaymentIntent in Stripe by the displayed booking ID in metadata.
Verify the charge, customer and all refunds before acting. Partial, failed,
ambiguous or mismatched refunds require review. After five consecutive errors
the worker stops automatic submission. Resolve in Stripe and verify the signed
refund event reaches the webhook. A single successful full refund clears the
alert on the next check. Multiple refunds require manual reconciliation.
To pause automated submissions, pause the scheduler and review outstanding
jobs before resuming. Reverting Hosting alone does not stop queued jobs.

The Function runs in `us-west2`; its production webhook URL is:

    https://us-west2-amovingservice-web-2026.cloudfunctions.net/stripeWebhook

Never paste either secret into chat, a Git commit, or a browser environment
file. Do not deploy the customer booking UI to Hosting until the Function and
the signed webhook are both live.

## Required business inputs before enabling live lead delivery

- Owner-approved public email and phone number
- Verified service areas and real services offered
- Privacy/contact policy and permitted follow-up channels
- Billing approval for the Firebase server component and Stripe webhook
- Stripe secret and webhook signing secrets entered directly into a server-side
  secret manager, never pasted into source control

## Security tests

The `validate` check runs on PRs and on `main`. It builds the site with demo
Firebase settings, runs browser smoke tests with off-origin traffic blocked,
checks dependency advisories, and runs Firestore and Functions tests against a
loopback emulator. To run the same checks locally with Node 22, Java 21 and
Playwright Chromium:

```sh
npm ci
npm --prefix functions ci
npx playwright install chromium
npm run check
npm --prefix functions run build
node --test tests/*.test.mjs
VITE_FIREBASE_API_KEY=demo-api-key VITE_FIREBASE_AUTH_DOMAIN=demo-ams-ci.firebaseapp.com \
  VITE_FIREBASE_PROJECT_ID=demo-ams-ci VITE_FIREBASE_APP_ID=1:1234567890:web:demo npm run build
npx -y firebase-tools@15.38.1 emulators:exec --only hosting,firestore --project demo-ams-ci \
  'node scripts/check-release.mjs http://127.0.0.1:5505 --compare-build && node tests/hosting-browser.mjs && node tests/firestore-rules.mjs && node --test functions/tests/*.test.mjs'
```

| Surface | Coverage |
| --- | --- |
| Public pages, booking, quotes, login, staff portal and discovery | Browser navigation and signed-out access, no-JavaScript homepage, Hosting headers and status codes |
| Customer profiles, quote and booking inputs, staff alerts and booking queue | Firestore ownership, verified-email and staff claims, bounded fields, immutable payment data and denied client writes |
| Booking checkout and availability callables | Authorization, seeded malformed-input and field-boundary checks, and rejection before any Stripe request |
| Stripe and SES endpoints and background workers | Signed synthetic event fixtures, rejected unsigned requests, payment-state transitions, and email retry and suppression rules |
| Source, dependencies and Git history | GitHub CodeQL, npm audit, GitHub secret scanning and push protection, and a scheduled fully redacted Gitleaks scan |

The callable tests invoke Firebase handlers locally with synthetic Auth claims.
The handlers use Firebase's callable protocol and the webhooks use Stripe and
SNS event schemas. There is no site-owned REST surface to fuzz with RESTler or
Schemathesis. The newsletter's independent Functions codebase has its own
tests, and real Google sign-in, Stripe payments and email delivery are outside
this repository's CI.

The **Scheduled security review** runs weekly on `main` and can be run
manually from Actions. ZAP only makes the eight loopback GET requests in
`tests/security/zap.yaml`. It runs passive rules, with no spider or active
scanner. Run it locally using the pinned ZAP version and the Hosting-only
emulator, then pass its JSON output to `tests/security/summarize-zap.mjs`.
Use the downloadable JSON and Markdown for triage. The reports contain only
rule IDs, severity, confidence and instance counts. Raw reports and secret
scan output are excluded. A high-severity ZAP alert with medium or higher
confidence fails the scheduled check. Confirm findings against the local
build before opening an issue, and use GitHub private vulnerability reporting
for sensitive results. Deterministic test failures and high or critical npm
advisories fail the required PR check. A failing seeded property prints its
seed and shrink path for local reproduction. The initial ZAP run reported a
low-severity missing `nosniff` header for `security.txt` in the Hosting emulator.
A GET to the public Hosting endpoint returned `X-Content-Type-Options: nosniff`.

## App Check monitoring

The website build uses `VITE_FIREBASE_APP_CHECK_SITE_KEY`, a public reCAPTCHA
Enterprise site key. The SDK initializes only on the four production web
hosts listed in `src/firebase.ts`. Local builds and Hosting preview channels
do not need a key. Firestore and Firebase Authentication collect App Check
metrics in monitoring mode. Cloud Functions callable token verification is
visible in Cloud Logging under `firebase-log-type=callable-request-verification`.
Keep enforcement off until the production metrics cover signed-in customer
and staff workflows. Use the Firebase Console under **App Check** to review
verified and unverified request counts.
