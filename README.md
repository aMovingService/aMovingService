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

The pricing policy is $125 per hour, with a $250 two-hour booking deposit.
The deposit is credited to the final bill and is refundable with 48+ hours'
notice.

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
