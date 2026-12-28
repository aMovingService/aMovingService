import "./staff-dashboard.css";
import { NewsletterAdmin, NewsletterSubscription } from "./newsletter/Newsletter";
import { FormEvent, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User
} from "@firebase/auth";
import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from "@firebase/firestore";
import { httpsCallable } from "@firebase/functions";
import { auth, db, firebaseEnabled, functions, googleProvider } from "./firebase";
import { quotePathForAlert } from "./staff-quote";
import { HOURLY_RATE_CENTS, DEPOSIT_CENTS } from "./estimate-document";
const StaffEstimates = lazy(() => import("./StaffEstimates"));

const LegalChecklist = lazy(() => import("./LegalChecklist").then((module) => ({ default: module.LegalChecklist })));

const site = {
  name: "A Moving Service",
  phoneDisplay: "(415) 214-5474",
  phoneHref: "tel:+14152145474",
  email: "contact@amovingservice.com",
  serviceArea: "San Francisco Bay Area"
};
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const hourlyRate = money.format(HOURLY_RATE_CENTS / 100);
const deposit = money.format(DEPOSIT_CENTS / 100);

type MoveSize = "studio" | "one-bedroom" | "two-bedroom" | "three-bedroom" | "four-plus" | "commercial" | "unknown";
type MoveForm = {
  fullName: string; email: string; phone: string; password: string; moveDate: string;
  moveSize: MoveSize; origin: string; destination: string; details: string;
  callWindow: string; arrivalWindow: string;
};
type RecordItem = { id: string; status?: string; paymentStatus?: string; refundStatus?: string; moveDate?: { toDate?: () => Date } };
type StaffBooking = RecordItem & { ownerUid: string; fullName?: string; origin?: string; destination?: string; arrivalWindow?: string };
type StaffAlert = { id: string; title?: string; message?: string; createdAt?: { toDate?: () => Date } };
type StaffQuote = {
  fullName?: string; email?: string; phone?: string; moveDate?: { toDate?: () => Date };
  moveSize?: string; origin?: string; destination?: string; preferredCallWindow?: string; details?: string;
};
const blankMove: MoveForm = { fullName: "", email: "", phone: "", password: "", moveDate: "", moveSize: "unknown", origin: "", destination: "", details: "", callWindow: "", arrivalWindow: "" };

// Keeps an unpaid booking form on this device while the customer verifies their
// email. The password is never stored, and the copy expires after a day.
const BOOKING_DRAFT_KEY = "ams_booking_draft_v1";
const BOOKING_DRAFT_MS = 24 * 60 * 60 * 1000;
const NO_SECOND_STOP = "No second stop";

function saveBookingDraft(uid: string, data: MoveForm) {
  try { localStorage.setItem(BOOKING_DRAFT_KEY, JSON.stringify({ uid, savedAt: Date.now(), data: { ...data, password: "" } })); } catch { /* Storage can be blocked; the open form still has the details. */ }
}
function clearBookingDraft() {
  try { localStorage.removeItem(BOOKING_DRAFT_KEY); } catch { /* Nothing was stored. */ }
}
function loadBookingDraft(uid: string): MoveForm | null {
  try {
    const draft = JSON.parse(localStorage.getItem(BOOKING_DRAFT_KEY) ?? "null");
    if (!draft) return null;
    if (draft.uid === uid && Date.now() - draft.savedAt < BOOKING_DRAFT_MS) return { ...blankMove, ...draft.data, password: "" };
    clearBookingDraft();
  } catch { clearBookingDraft(); }
  return null;
}

async function openCheckout(bookingId: string) {
  const checkout = httpsCallable<{ bookingId: string }, { checkoutUrl: string }>(functions!, "createCheckoutSession");
  window.location.assign((await checkout({ bookingId })).data.checkoutUrl);
}

function ArrowUpRight() { return <svg aria-hidden="true" viewBox="0 0 24 24" className="icon icon-arrow"><path d="M5 19 19 5M8 5h11v11" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" /></svg>; }
function ProfileIcon() { return <svg aria-hidden="true" viewBox="0 0 24 24" className="profile-icon"><circle cx="12" cy="8" r="3.25" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M5.5 20c.65-3.15 3.18-5 6.5-5s5.85 1.85 6.5 5" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" /></svg>; }
function RouteMark() { return <svg aria-hidden="true" className="route-mark" viewBox="0 0 48 48"><path d="M7 37c5.8 4 12.4 4.7 18.7 1.6C32.5 35.4 32.7 26 39 18" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="3" /><circle cx="8" cy="37" fill="currentColor" r="3.5" /><circle cx="39" cy="18" fill="currentColor" r="3.5" /></svg>; }
function Brand() { return <a className="brand" href="/" aria-label="A Moving Service home"><span className="brand-mark" aria-hidden="true">A</span><span><strong>A Moving</strong><small>Service</small></span></a>; }

function useUser() {
  const [user, setUser] = useState<User | null>(() => auth?.currentUser ?? null);
  useEffect(() => auth ? onAuthStateChanged(auth, setUser) : undefined, []);
  return user;
}

function errorMessage(error: unknown) {
  const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
  if (code === "auth/email-already-in-use") return "An account already exists for that email. Please sign in instead.";
  if (code === "auth/invalid-credential" || code === "auth/wrong-password") return "That email or password did not match an account.";
  if (code === "auth/weak-password") return "Please choose a password with at least 8 characters.";
  if (code === "auth/unauthorized-domain") return "This domain is not authorized in Firebase Authentication yet. Please refresh and try again.";
  if (code === "auth/operation-not-allowed") return "Google sign-in is not enabled for this Firebase project.";
  if (code === "auth/popup-blocked") return "Your browser blocked the Google sign-in window. Allow popups for this site and try again.";
  if (code === "auth/popup-closed-by-user") return "Google sign-in was closed before it finished. Please try again.";
  if (code === "auth/network-request-failed") return "Firebase could not reach the sign-in service. Check your connection and try again.";
  return "Something did not go through. Please try again.";
}

async function createCustomerAccount(data: MoveForm, continuePath = "/account") {
  if (!auth) throw new Error("Firebase is not configured.");
  const result = await createUserWithEmailAndPassword(auth, data.email.trim(), data.password);
  await updateProfile(result.user, { displayName: data.fullName.trim() });
  await sendEmailVerification(result.user, { url: window.location.origin + continuePath });
  return result.user;
}

async function saveProfile(user: User, data: MoveForm) {
  if (!db) throw new Error("Firebase is not configured.");
  const profile = doc(db, "customers", user.uid);
  const dataToSave = { schemaVersion: 1, uid: user.uid, fullName: data.fullName.trim(), email: data.email.trim().toLowerCase(), phone: data.phone.trim(), updatedAt: serverTimestamp() };
  if ((await getDoc(profile)).exists()) await updateDoc(profile, dataToSave);
  else await setDoc(profile, { ...dataToSave, createdAt: serverTimestamp() });
}

function Header({ user, leading }: { user: User | null; leading?: ReactNode }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [sessionUser, setSessionUser] = useState<User | null>(() => user ?? auth?.currentUser ?? null);
  const [isStaffMember, setIsStaffMember] = useState(false);
  const [authReady, setAuthReady] = useState(!auth);
  useEffect(() => auth ? onAuthStateChanged(auth, (nextUser) => { setSessionUser(nextUser); setAuthReady(true); }) : undefined, []);
  const activeUser = sessionUser ?? user;
  useEffect(() => {
    if (!activeUser) { setIsStaffMember(false); return; }
    void activeUser.getIdTokenResult().then((token) => setIsStaffMember(token.claims.staff === true)).catch(() => setIsStaffMember(false));
  }, [activeUser]);
  const close = () => dialogRef.current?.close();
  const dashboard = isStaffMember ? "/admin" : "/account";
  return <header className="site-header"><div className="shell header-inner"><div className="header-brand">{leading}<Brand /></div><nav className="desktop-nav" aria-label="Primary navigation"><a href="/#how-it-works">How it works</a><a href="/#pricing">Pricing</a><a href="/quote">Get a quote</a></nav><div className="header-actions"><a className="button button-small button-primary" href="/book">Book moving help <ArrowUpRight /></a>{activeUser ? <details className="profile-menu"><summary className="header-account" aria-label="Open account menu"><ProfileIcon /><span>My account</span></summary><div className="profile-menu__panel"><p><strong>{activeUser.displayName || "Your account"}</strong><small>{activeUser.email}</small></p><a href={dashboard}>Dashboard</a>{isStaffMember ? <a href="/admin">Staff workspace</a> : <a href="/moves">My moves</a>}<a href="/settings">Settings</a><button type="button" onClick={() => auth && signOut(auth).then(() => { clearBookingDraft(); window.location.assign("/"); })}>Sign out</button></div></details> : authReady ? <a className="header-account" href="/login" aria-label="Log in or create an account"><ProfileIcon /><span>Log in</span></a> : <span className="header-account" aria-label="Checking account session"><ProfileIcon /><span>Checking account session</span></span>}<button className="menu-button" type="button" onClick={() => dialogRef.current?.showModal()} aria-label="Open navigation menu"><span /><span /></button></div></div><dialog className="mobile-dialog" ref={dialogRef} aria-label="Mobile navigation"><div className="mobile-dialog__inner"><div className="mobile-dialog__top"><Brand /><button className="menu-button menu-button--close" type="button" onClick={close} aria-label="Close navigation menu">×</button></div><nav className="mobile-nav" aria-label="Mobile navigation"><a href="/#how-it-works" onClick={close}>How it works</a><a href="/#pricing" onClick={close}>Pricing</a><a href="/quote" onClick={close}>Get a quote</a>{authReady && <a href={activeUser ? dashboard : "/login"} onClick={close}>{activeUser ? "Dashboard" : "Log in"}</a>}{activeUser && !isStaffMember && <a href="/moves" onClick={close}>My moves</a>}{activeUser && <a href="/settings" onClick={close}>Settings</a>}<a href="/admin" onClick={close}>Staff portal</a></nav><a className="button button-primary mobile-quote" href="/book" onClick={close}>Book moving help <ArrowUpRight /></a></div></dialog></header>;
}

function HeroIllustration() { return <div className="hero-visual" aria-hidden="true"><div className="hero-grid" /><div className="sun-disc" /><svg className="hero-route" viewBox="0 0 600 520" fill="none"><path d="M12 468C89 388 113 312 187 297c76-15 103 86 194 42 75-36 81-143 192-194" stroke="currentColor" strokeDasharray="3 13" strokeLinecap="round" strokeWidth="4" /><circle cx="12" cy="468" fill="currentColor" r="8" /><circle cx="573" cy="145" fill="currentColor" r="8" /></svg><div className="box box-one"><span>01</span></div><div className="box box-two"><span>02</span></div><div className="box box-three"><span>03</span></div><div className="move-note"><RouteMark /><span>Your move,<br />mapped out.</span></div></div>; }

function Footer() { return <footer className="site-footer"><div className="shell footer-inner"><div className="footer-brand"><Brand /><p>© {new Date().getFullYear()} {site.name}</p></div><div className="footer-contact"><strong>Plan your move</strong><a href={site.phoneHref}>{site.phoneDisplay}</a><a href={`mailto:${site.email}`}>{site.email}</a><span>{site.serviceArea}</span></div><nav className="footer-links" aria-label="Footer navigation"><a href="/book">Book moving help</a><a href="/quote">Get a quote</a><a href="/contact">Contact</a><a href="/login">Log in</a><a href="/admin">Staff portal</a><a href="/newsletter">Newsletter</a><a href="/terms">Booking terms</a><a href="/privacy">Privacy</a></nav></div></footer>; }

function Home({ user }: { user: User | null }) {
  return <><Header user={user} /><main id="main-content"><section className="hero shell"><div className="hero-copy"><p className="eyebrow"><RouteMark /> Moving labor, by the hour</p><h1>You get the truck. We do the <em>lifting</em>.</h1><p className="hero-lede">Labor-only moving help in the San Francisco Bay Area. You rent and drive the truck; two helpers load, unload, and pack for {hourlyRate}/hour total.</p><div className="hero-actions"><a className="button button-primary" href="/book">Book moving help <ArrowUpRight /></a><a className="text-link" href="/quote">Get a quote <ArrowUpRight /></a></div></div><HeroIllustration /></section><section className="statement-section" id="how-it-works"><div className="shell"><div className="section-intro"><p className="eyebrow">How it works</p><h2>Your truck, our hands.</h2></div><ol className="steps-grid"><li><span>01</span><h3>Line up your truck</h3><p>Rent a truck or container and choose who will drive it. We don’t supply trucks or transport your belongings.</p></li><li><span>02</span><h3>Tell us the job</h3><p>Share your date, locations, stairs, and heavy items. Reserve online, or ask for a planning call first.</p></li><li><span>03</span><h3>We do the lifting</h3><p>Once we confirm availability, we meet you there to load, unload, or pack.</p></li></ol></div></section><section className="pricing-section" id="pricing"><div className="shell pricing-grid"><div><p className="eyebrow">Simple starting rate</p><h2>{hourlyRate}/hour.</h2><p>That covers two helpers. Start with a two-hour minimum, reserved with a {deposit} booking deposit.</p></div><div className="pricing-card"><strong>{deposit}</strong><span>Two-hour booking deposit</span><p>Applied to your final labor bill. If we’re unavailable, we refund your full deposit. If you cancel, give at least 48 hours’ notice for a full refund.</p><a className="text-link" href="/book">Book moving help <ArrowUpRight /></a></div></div></section><section className="details-section shell"><div className="details-art" aria-hidden="true"><div className="details-art__circle" /><div className="details-art__paper" /><span>Details<br />matter.</span></div><div className="details-copy"><p className="eyebrow">Built around your move</p><h2>Useful plans begin with useful details.</h2><p>Dates, access, truck size, and the kind of help you have in mind all shape the job. Your account keeps your requests in one private place.</p><div className="detail-list"><div><span>01</span><strong>Your timing</strong><p>When your truck will be ready.</p></div><div><span>02</span><strong>Your locations</strong><p>Where you need loading or unloading help.</p></div><div><span>03</span><strong>Your priorities</strong><p>The details that deserve extra attention.</p></div></div></div></section><section className="faq-section"><div className="shell faq-layout"><div><p className="eyebrow eyebrow-light">Questions</p><h2>Know what you are reserving.</h2><p>We make the starting rate and booking policy clear before you pay.</p></div><div className="faq-list"><details open><summary>Do you provide the truck?<span>+</span></summary><p>No. We provide labor only. You rent the truck or container and drive it, or arrange a licensed carrier. We load, unload, and pack.</p></details><details><summary>How many helpers do I get?<span>+</span></summary><p>Two. The {hourlyRate}/hour rate is the total for both helpers, not a price per person.</p></details><details><summary>What is the booking deposit?<span>+</span></summary><p>The {deposit} deposit reserves the first two hours of labor and is credited to your final labor bill.</p></details><details><summary>What is the cancellation policy?<span>+</span></summary><p>If we decline your booking because we’re unavailable, we refund the full $250 to your original payment method. If you cancel, your deposit is fully refundable with at least 48 hours’ notice. It is nonrefundable if you cancel less than 48 hours before your move.</p></details><details><summary>Can I request a quote first?<span>+</span></summary><p>Yes. Share your move details and preferred call window; we’ll use your request to begin the conversation.</p></details></div></div></section><section className="quote-section"><div className="shell quote-layout"><div className="quote-intro"><p className="eyebrow eyebrow-light">Two ways to begin</p><h2>Talk first or reserve now.</h2><p>Both paths create a private customer account, so you can return to your move details later.</p></div><div className="path-actions"><a className="path-card" href="/quote"><span>01</span><h3>Get a quote</h3><p>Share details and request a call.</p><ArrowUpRight /></a><a className="path-card path-card--light" href="/book"><span>02</span><h3>Book moving help</h3><p>Choose your date and pay the {deposit} booking deposit.</p><ArrowUpRight /></a></div></div></section></main><Footer /></>;
}

function MoveFields({ data, setData, booking }: { data: MoveForm; setData: (next: MoveForm) => void; booking: boolean }) {
  const update = (field: keyof MoveForm, value: string) => setData({ ...data, [field]: value });
  return <div className="form-grid"><label htmlFor="name">Your name<input id="name" autoComplete="name" maxLength={120} onChange={(event) => update("fullName", event.target.value)} required value={data.fullName} /></label><label htmlFor="email">Email<input id="email" autoComplete="email" maxLength={254} onChange={(event) => update("email", event.target.value)} required type="email" value={data.email} /></label><label htmlFor="phone">Phone<input id="phone" autoComplete="tel" inputMode="tel" maxLength={32} minLength={7} onChange={(event) => update("phone", event.target.value)} required value={data.phone} /></label><label htmlFor="move-date">Move date<input id="move-date" min={new Date().toISOString().slice(0, 10)} onChange={(event) => update("moveDate", event.target.value)} required type="date" value={data.moveDate} /></label><label htmlFor="move-size">Move size<select id="move-size" onChange={(event) => update("moveSize", event.target.value)} value={data.moveSize}><option value="unknown">Not sure yet</option><option value="studio">Studio</option><option value="one-bedroom">One bedroom</option><option value="two-bedroom">Two bedrooms</option><option value="three-bedroom">Three bedrooms</option><option value="four-plus">Four+ bedrooms</option><option value="commercial">Commercial</option></select></label><label htmlFor={booking ? "arrival-window" : "call-window"}>{booking ? "Preferred arrival window" : "Best call time"}<select id={booking ? "arrival-window" : "call-window"} onChange={(event) => update(booking ? "arrivalWindow" : "callWindow", event.target.value)} required value={booking ? data.arrivalWindow : data.callWindow}><option value="">Select one</option><option value="morning">Morning</option><option value="midday">Midday</option><option value="afternoon">Afternoon</option>{!booking && <option value="evening">Evening</option>}</select></label><label htmlFor="origin">Where do you need help?<input id="origin" maxLength={160} onChange={(event) => update("origin", event.target.value)} placeholder="City or neighborhood" required value={data.origin} /></label><label htmlFor="destination">Second stop<span className="optional">Optional, if we’re helping at both ends</span><input id="destination" maxLength={160} onChange={(event) => update("destination", event.target.value)} placeholder="City or neighborhood" value={data.destination} /></label><label className="form-full" htmlFor="details">Anything else we should know?<span className="optional">Optional</span><textarea id="details" maxLength={4000} onChange={(event) => update("details", event.target.value)} placeholder="Truck size, stairs or elevator, heavy items, or packing help" rows={4} value={data.details} /></label><label className="form-full form-check" htmlFor="own-truck"><input id="own-truck" required type="checkbox" /><span>I’m arranging the truck and driver. I understand A Moving Service provides labor only and doesn’t transport belongings.</span></label></div>;
}

function AccountPassword({ data, setData, user }: { data: MoveForm; setData: (next: MoveForm) => void; user: User | null }) {
  if (user) return null;
  return <label className="account-password" htmlFor="password">Create a password<span className="optional">8+ characters — creates your private customer account</span><input id="password" autoComplete="new-password" minLength={8} onChange={(event) => setData({ ...data, password: event.target.value })} required type="password" value={data.password} /></label>;
}

function MovePage({ user, booking }: { user: User | null; booking: boolean }) {
  const [data, setData] = useState<MoveForm>({ ...blankMove, fullName: user?.displayName ?? "", email: user?.email ?? "" });
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  useEffect(() => {
    const draft = booking && user ? loadBookingDraft(user.uid) : null;
    if (draft) {
      setData(draft);
      setStatus("We kept your booking details. Review them, then continue to payment.");
      return;
    }
    setData((current) => ({ ...current, fullName: current.fullName || user?.displayName || "", email: current.email || user?.email || "" }));
  }, [booking, user]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || !db || !firebaseEnabled || (booking && !functions)) { setStatus("The secure customer service is being connected. Please try again shortly."); return; }
    setSaving(true); setStatus("");
    try {
      const activeUser = user ?? await createCustomerAccount(data, booking ? "/book" : "/account");
      // Checkout and the database read the verified flag from the ID token, which
      // can stay stale after the account itself shows as verified.
      if (booking && (await activeUser.getIdTokenResult()).claims.email_verified !== true) {
        await activeUser.reload();
        if (!activeUser.emailVerified) {
          saveBookingDraft(activeUser.uid, data);
          // A new account was just sent its link, so only an existing one needs an email here.
          if (user && !verifying) await sendEmailVerification(activeUser, { url: `${window.location.origin}/book` });
          setStatus(verifying
            ? "Your email isn’t verified yet. Open the link we sent, then press the button again. Check your spam folder if you don’t see it."
            : "Check your email and open the verification link, then come back here to pay the deposit. We kept your details on this device; nothing has been charged.");
          setVerifying(true); setSaving(false); return;
        }
        await activeUser.getIdToken(true);
      }
      await saveProfile(activeUser, data);
      const common = { schemaVersion: 1, ownerUid: activeUser.uid, fullName: data.fullName.trim(), email: data.email.trim().toLowerCase(), phone: data.phone.trim(), moveDate: new Date(`${data.moveDate}T12:00:00`), moveSize: data.moveSize, origin: data.origin.trim(), destination: data.destination.trim() || NO_SECOND_STOP, details: data.details.trim(), createdAt: serverTimestamp() };
      if (!booking) {
        await addDoc(collection(db, "customers", activeUser.uid, "quotes"), { ...common, status: "submitted", preferredCallWindow: data.callWindow, submittedAt: serverTimestamp() });
        window.location.assign("/account?notice=quote-saved");
      } else {
        const record = await addDoc(collection(db, "customers", activeUser.uid, "bookingRequests"), { ...common, status: "awaiting_payment", paymentStatus: "unpaid", arrivalWindow: data.arrivalWindow, hourlyRateCents: HOURLY_RATE_CENTS, depositCents: DEPOSIT_CENTS, updatedAt: serverTimestamp() });
        clearBookingDraft();
        await openCheckout(record.id);
      }
    } catch (error) { setStatus(errorMessage(error)); setSaving(false); }
  }
  const title = booking ? "Reserve your moving help." : "Tell us what needs lifting.";
  const description = booking ? <><strong>{hourlyRate}/hour for two helpers</strong>, with a <strong>{deposit} two-hour booking deposit</strong>, credited toward your final bill. You provide the truck.</> : <>We’ll create a private account for you, save your request, and use your preferred time to schedule a call.</>;
  return <><Header user={user} /><main className="form-page shell" id="main-content"><a className="back-link" href="/"><span>←</span> Back home</a><div className="form-page__intro"><p className="eyebrow">{booking ? "Book moving help" : "Get a quote"}</p><h1>{title}</h1><p>{description}</p>{booking && <p className="form-page__hint">If we’re unavailable, we refund your full deposit. If you cancel, give at least 48 hours’ notice for a full refund.</p>}{!user && <p className="form-page__hint">Already have an account? <a href={`/login?next=${booking ? "book" : "quote"}`}>Sign in</a>.</p>}</div><form className="customer-form" onSubmit={submit}><MoveFields booking={booking} data={data} setData={setData} /><AccountPassword data={data} setData={setData} user={user} /><div className="form-footer form-footer--page"><p>{booking ? `You will continue to Stripe’s secure checkout to pay the ${deposit} deposit. Payment places your booking in pending availability approval; it is not an automatic confirmation.` : "We use these details to prepare your quote and call. Your account keeps them private."}</p><button className="button button-primary" disabled={saving} type="submit">{saving ? "Saving your request…" : verifying ? "I’ve verified my email" : booking ? `Continue to ${deposit} payment` : "Save request & book a call"} <ArrowUpRight /></button></div>{status && <p className="form-status form-status--page" role="alert">{status}</p>}</form></main><Footer /></>;
}

type LoginTarget = "/account" | "/book" | "/quote" | "/admin" | "/newsletter";

function loginTarget(): LoginTarget {
  const next = new URLSearchParams(window.location.search).get("next");
  if (next === "book") return "/book";
  if (next === "quote") return "/quote";
  if (next === "staff") return "/admin";
  if (next === "newsletter") return "/newsletter";
  return "/account";
}

async function continueAfterLogin(user: User, target: LoginTarget) {
  let isStaffMember = false;
  if (functions && user.emailVerified) {
    await httpsCallable<undefined, { role: "admin" | "employee" | "customer"; staff: boolean }>(functions, "bootstrapAccountAccess")();
    const token = await user.getIdTokenResult(true);
    isStaffMember = token.claims.staff === true;
  }
  // People signing in specifically to make a booking or quote keep their
  // intended destination; ordinary staff logins go to the staff workspace.
  window.location.assign(target === "/account" && isStaffMember ? "/admin" : target);
}

function Login({ user }: { user: User | null }) {
  const target = loginTarget();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [status, setStatus] = useState(""); const [submitting, setSubmitting] = useState(false); const [resetting, setResetting] = useState(false);
  const loginHandled = useRef(false);
  useEffect(() => { if (user && !loginHandled.current) { loginHandled.current = true; void continueAfterLogin(user, target).catch((error) => setStatus(errorMessage(error))); } }, [target, user]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth) return;
    setSubmitting(true); setStatus("");
    try {
      loginHandled.current = true;
      if (mode === "signup") {
        const newUser = await createCustomerAccount({ ...blankMove, fullName: name, phone, email, password });
        await saveProfile(newUser, { ...blankMove, fullName: name, phone, email, password });
        setStatus("Your account is ready. Check your email to verify your address.");
        await continueAfterLogin(newUser, target);
      } else {
        const result = await signInWithEmailAndPassword(auth, email, password);
        await continueAfterLogin(result.user, target);
      }
    } catch (error) { loginHandled.current = false; setStatus(errorMessage(error)); setSubmitting(false); }
  }
  async function signInWithGoogle() {
    if (!auth || !googleProvider) return;
    setSubmitting(true); setStatus("");
    try { loginHandled.current = true; const result = await signInWithPopup(auth, googleProvider); await continueAfterLogin(result.user, target); } catch (error) { loginHandled.current = false; setStatus(errorMessage(error)); setSubmitting(false); }
  }
  async function resetPassword() {
    if (!auth || !email.trim()) { setStatus("Enter your email address first, then select password reset."); return; }
    setResetting(true); setStatus("");
    try { await sendPasswordResetEmail(auth, email.trim()); setStatus("If an account matches that address, we’ve sent password-reset instructions."); } catch { setStatus("We could not start password reset. Please try again shortly."); } finally { setResetting(false); }
  }
  return <><Header user={user} /><main className="auth-page shell" id="main-content"><div className="auth-card"><p className="eyebrow">{target === "/admin" ? "Staff access" : "Your account"}</p><h1>{mode === "signin" ? "Welcome back." : "Create your account."}</h1><p>{target === "/admin" ? "Employees and administrators use the same secure sign-in. Access is assigned after authentication." : "Customers can save and manage move details here. Staff accounts are routed to their workspace automatically."}</p><div className="auth-switch" role="tablist" aria-label="Account action"><button type="button" aria-selected={mode === "signin"} className={mode === "signin" ? "is-active" : ""} onClick={() => { setMode("signin"); setStatus(""); }}>Log in</button><button type="button" aria-selected={mode === "signup"} className={mode === "signup" ? "is-active" : ""} onClick={() => { setMode("signup"); setStatus(""); }}>Sign up</button></div><button className="button button-outline auth-google" disabled={submitting} onClick={signInWithGoogle} type="button">Continue with Google <ArrowUpRight /></button><div className="auth-divider"><span>or use email</span></div><form onSubmit={submit}>{mode === "signup" && <><label>Full name<input autoComplete="name" maxLength={120} onChange={(event) => setName(event.target.value)} required value={name} /></label><label>Phone<input autoComplete="tel" inputMode="tel" maxLength={32} minLength={7} onChange={(event) => setPhone(event.target.value)} required value={phone} /></label></>}<label>Email<input autoComplete="email" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></label><label>Password<input autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label><button className="button button-primary" disabled={submitting} type="submit">{submitting ? "Please wait…" : mode === "signup" ? "Create account" : "Log in"} <ArrowUpRight /></button></form>{mode === "signin" && <button className="auth-reset" disabled={resetting} onClick={resetPassword} type="button">{resetting ? "Sending reset…" : "Forgot your password?"}</button>}<p className="form-page__hint">{mode === "signin" ? "New here? Create a customer account, or use your approved staff login." : "Already have an account? Log in instead."}</p>{status && <p className="form-status form-status--page" role="alert">{status}</p>}</div></main><Footer /></>;
}

function Account({ user, page = "dashboard" }: { user: User | null; page?: "dashboard" | "moves" }) {
  const [quotes, setQuotes] = useState<RecordItem[]>([]); const [bookings, setBookings] = useState<RecordItem[]>([]); const [status, setStatus] = useState(""); const [paying, setPaying] = useState("");
  useEffect(() => { if (!user || !db) return; const stopQuotes = onSnapshot(query(collection(db, "customers", user.uid, "quotes"), orderBy("createdAt", "desc")), (snapshot) => setQuotes(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))), () => setStatus("We could not load your quote requests.")); const stopBookings = onSnapshot(query(collection(db, "customers", user.uid, "bookingRequests"), orderBy("createdAt", "desc")), (snapshot) => setBookings(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))), () => setStatus("We could not load your booking requests.")); return () => { stopQuotes(); stopBookings(); }; }, [user]);
  useEffect(() => { if (!user) return; void user.getIdTokenResult().then((token) => { if (token.claims.staff === true) window.location.replace("/admin"); }); }, [user]);
  if (!user) return <Login user={user} />;
  const notice = new URLSearchParams(window.location.search).get("notice");
  const printDate = (item: RecordItem) => item.moveDate?.toDate?.().toLocaleDateString() ?? "Move date pending";
  function bookingLabel(item: RecordItem) {
    if (item.status === "availability_declined") {
      const prefix = "Requested time unavailable · ";
      switch (item.refundStatus) {
        case "queued": return prefix + deposit + " refund requested";
        case "pending": return prefix + "Stripe is processing your " + deposit + " refund";
        case "succeeded": return prefix + deposit + " refunded to your original payment method";
        case "needs_review": return prefix + "Our team needs to check your deposit. Reference " + item.id;
        default: return prefix + "Contact us about your deposit";
      }
    }
    if (item.status === "confirmed") return "Availability approved";
    if (item.paymentStatus === "paid") return "Deposit paid — pending approval";
    if (item.paymentStatus === "expired") return "Payment link expired";
    if (item.paymentStatus === "failed") return "Payment unsuccessful — please try again";
    return "Awaiting payment";
  }
  const canPay = (item: RecordItem) => item.status === "awaiting_payment" && item.paymentStatus === "unpaid" && (item.moveDate?.toDate?.().getTime() ?? 0) > Date.now();
  async function payDeposit(bookingId: string) {
    setPaying(bookingId); setStatus("");
    try { await openCheckout(bookingId); } catch { setStatus("We could not open checkout. Please try again, or call us."); setPaying(""); }
  }
  const movesPage = page === "moves";
  return <><Header user={user} /><main className="account-page shell" id="main-content"><div className="account-heading"><p className="eyebrow">{movesPage ? "My moves" : "Customer dashboard"}</p><h1>{movesPage ? "Every request, in one place." : "Your move, clearly organized."}</h1><p>Signed in as <strong>{user.email}</strong>.</p>{!user.emailVerified && <div className="verification-note"><strong>Verify your email before paying a booking deposit.</strong><button type="button" onClick={() => sendEmailVerification(user).then(() => setStatus("Verification email sent. Check your inbox, then refresh this page.")).catch(() => setStatus("We could not send a verification email. Please try again later."))}>Send verification email</button></div>}{notice === "quote-saved" && <p className="account-success">Your quote request was saved. We’ll use your preferred call window to follow up.</p>}{new URLSearchParams(window.location.search).get("checkout") === "success" && <p className="account-success">Stripe is confirming your deposit. Your booking remains pending availability approval.</p>}</div><div className="account-actions"><a className="button button-primary" href="/book">Book moving help <ArrowUpRight /></a><a className="button button-outline" href="/quote">Request another quote</a>{!movesPage && <a className="text-link" href="/moves">View my moves <ArrowUpRight /></a>}</div><section className="account-section"><h2>Quote requests</h2>{quotes.length ? <ul className="record-list">{quotes.map((item) => <li key={item.id}><strong>{printDate(item)}</strong><span>{item.status ?? "submitted"}</span></li>)}</ul> : <p>You have not submitted a quote request yet.</p>}</section><section className="account-section"><h2>Bookings</h2>{bookings.length ? <ul className="record-list">{bookings.map((item) => <li key={item.id}><strong>{printDate(item)}</strong><span>{bookingLabel(item)}</span>{canPay(item) && <button className="button button-small button-primary" disabled={!!paying} onClick={() => void payDeposit(item.id)} type="button">{paying === item.id ? "Opening checkout…" : `Pay ${deposit} deposit`}</button>}</li>)}</ul> : <p>You have not started a booking yet.</p>}</section>{status && <p className="form-status form-status--page" role="status">{status}</p>}</main><Footer /></>;
}

function Settings({ user }: { user: User | null }) {
  const [status, setStatus] = useState("");
  if (!user) return <Login user={user} />;
  const accountUser = user;
  async function sendReset() {
    if (!auth || !accountUser.email) return;
    try { await sendPasswordResetEmail(auth, accountUser.email); setStatus("Password-reset instructions have been sent to your email."); } catch { setStatus("We could not send password-reset instructions. Please try again shortly."); }
  }
  return <><Header user={user} /><main className="account-page shell settings-page" id="main-content"><div className="account-heading"><p className="eyebrow">Settings</p><h1>Manage your account.</h1><p>Review the details and security tools connected to your account.</p></div><section className="settings-card"><h2>Profile</h2><dl><div><dt>Name</dt><dd>{user.displayName || "Not provided"}</dd></div><div><dt>Email</dt><dd>{user.email || "Not provided"}</dd></div><div><dt>Email status</dt><dd>{user.emailVerified ? "Verified" : "Verification needed"}</dd></div></dl>{!user.emailVerified && <button className="button button-outline" type="button" onClick={() => sendEmailVerification(user).then(() => setStatus("Verification email sent. Check your inbox, then refresh this page.")).catch(() => setStatus("We could not send a verification email. Please try again later."))}>Send verification email</button>}</section><section className="settings-card"><h2>Security</h2><p>Use a unique password and keep your email account secure. Google accounts are managed through Google.</p><button className="button button-outline" type="button" onClick={sendReset}>Send password-reset email</button></section><section className="settings-card"><h2>Your move workspace</h2><p>Review quote requests, bookings, and availability updates from one private account.</p><a className="button button-primary" href="/moves">View my moves <ArrowUpRight /></a></section>{status && <p className="form-status form-status--page" role="status">{status}</p>}</main><Footer /></>;
}

function StaffQuoteDetails({ path, onEstimate }: { path: string; onEstimate: () => void }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<
    { status: "loading" | "missing" | "error" } | { status: "ready"; quote: StaffQuote }
  >({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || !db) return;
    let active = true;
    void getDocFromServer(doc(db, path)).then((snapshot) => {
      if (!active) return;
      setState(snapshot.exists() ? { status: "ready", quote: snapshot.data() as StaffQuote } : { status: "missing" });
    }).catch(() => { if (active) setState({ status: "error" }); });
    return () => { active = false; };
  }, [attempt, open, path]);

  const toggle = () => {
    setState({ status: "loading" });
    setOpen(!open);
  };
  return <div className="staff-quote">
    <button className="button button-small button-outline" type="button" onClick={toggle} aria-expanded={open}>
      {open ? "Hide quote" : "View quote"}
    </button>
    {open && state.status === "loading" && <p role="status">Loading quote…</p>}
    {open && state.status === "missing" && <p role="status">This quote is no longer on file.</p>}
    {open && state.status === "error" && <p role="status">Could not load the quote. <button type="button" className="text-button" onClick={() => {
      setState({ status: "loading" });
      setAttempt((value) => value + 1);
    }}>Try again</button></p>}
    {open && state.status === "ready" && <><dl className="staff-quote__details">
      <dt>Name</dt><dd>{state.quote.fullName || "Not provided"}</dd>
      <dt>Email</dt><dd>{state.quote.email || "Not provided"}</dd>
      <dt>Phone</dt><dd>{state.quote.phone || "Not provided"}</dd>
      <dt>Preferred call window</dt><dd>{state.quote.preferredCallWindow || "Not provided"}</dd>
      <dt>Move date</dt><dd>{state.quote.moveDate?.toDate?.().toLocaleDateString() ?? "Not provided"}</dd>
      <dt>Move size</dt><dd>{state.quote.moveSize || "Not provided"}</dd>
      <dt>Help needed at</dt><dd>{state.quote.origin || "Not provided"}</dd>
      <dt>Second stop</dt><dd>{state.quote.destination || "Not provided"}</dd>
      <dt>Notes</dt><dd>{state.quote.details || "None provided"}</dd>
    </dl><button type="button" className="button button-small button-outline" onClick={onEstimate}>Open call worksheet</button></>}
  </div>;
}

const staffSections = {
  overview: "Staff dashboard",
  bookings: "Booking queue",
  activity: "Recent activity",
  estimates: "Quote worksheets",
  legal: "Compliance checklist",
  newsletter: "Newsletter",
};
type StaffView = keyof typeof staffSections;
type ListState = "loading" | "ready" | "error";

function Admin() {
  const [session, setSession] = useState<{ user: User | null; staff: boolean; admin: boolean } | null>(null);
  useEffect(() => {
    let revision = 0;
    const unsubscribe = auth?.onIdTokenChanged(async (user) => {
      const current = ++revision;
      const token = await user?.getIdTokenResult().catch(() => null);
      if (current !== revision) return;
      const staff = token?.claims.staff === true && token.claims.email_verified === true;
      setSession({ user, staff, admin: staff && token?.claims.role === "admin" });
    });
    return () => { revision++; unsubscribe?.(); };
  }, []);

  const user = session?.user ?? null;
  if (session?.staff && user) return <StaffDashboard key={user.uid} user={user} isAdmin={session.admin} />;

  return <><Header user={user} /><main className="admin-page" id="main-content">
    <div className="admin-card">
      <Brand />
      <p className="eyebrow">Staff portal</p>
      <h1>Staff dashboard</h1>
      {!firebaseEnabled ? <p>Firebase configuration is being connected. Staff sign-in will be available shortly.</p>
        : !session ? <p role="status">Checking your account…</p>
        : !user ? <>
          <p>Employees and administrators sign in from the shared account page.</p>
          <a className="button button-primary" href="/login?next=staff">Log in <ArrowUpRight /></a>
        </> : <>
          <p>Signed in as <strong>{user.email ?? "staff member"}</strong>.</p>
          <p>This account does not have staff access. If you are an employee, ask an administrator to add your verified email address.</p>
          <a className="button button-outline" href="/account">Go to my account</a>
        </>}
      <a className="text-link" href="/">Return to the site <ArrowUpRight /></a>
    </div>
  </main><Footer /></>;
}

function StaffDashboard({ user, isAdmin }: { user: User; isAdmin: boolean }) {
  const [bookings, setBookings] = useState<StaffBooking[]>([]);
  const [refunds, setRefunds] = useState<StaffAlert[]>([]);
  const [refundState, setRefundState] = useState<ListState>("loading");
  const [alerts, setAlerts] = useState<StaffAlert[]>([]);
  const [bookingState, setBookingState] = useState<ListState>("loading");
  const [alertState, setAlertState] = useState<ListState>("loading");
  const [reloadLists, setReloadLists] = useState(0);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [reviewMessage, setReviewMessage] = useState("");
  const [staffView, setStaffView] = useState<StaffView>("overview");
  const [estimatePath, setEstimatePath] = useState<string | null>(null);
  const [estimatesOpened, setEstimatesOpened] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const view = staffView === "newsletter" && !isAdmin ? "overview" : staffView;

  useEffect(() => {
    if (!db) return;
    setBookingState("loading");
    return onSnapshot(query(collectionGroup(db, "bookingRequests"), where("status", "==", "pending_availability_approval")), (snapshot) => {
      const pending = snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as StaffBooking));
      pending.sort((first, second) => (
        (first.moveDate?.toDate?.().getTime() ?? Infinity) - (second.moveDate?.toDate?.().getTime() ?? Infinity)
      ));
      setBookings(pending);
      setBookingState("ready");
    }, () => setBookingState("error"));
  }, [reloadLists]);

  useEffect(() => {
    if (!db) return;
    setAlertState("loading");
    return onSnapshot(query(collection(db, "staffNotifications"), orderBy("createdAt", "desc"), limit(6)), (snapshot) => {
      setAlerts(snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as StaffAlert)));
      setAlertState("ready");
    }, () => setAlertState("error"));
  }, [reloadLists]);

  useEffect(() => {
    if (!db) return;
    setRefundState("loading");
    return onSnapshot(query(collection(db, "staffNotifications"), where("refundOpen", "==", true)), (snapshot) => {
      setRefunds(snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as StaffAlert)));
      setRefundState("ready");
    }, () => setRefundState("error"));
  }, [reloadLists]);

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    heading.current?.focus();
  }, [view]);

  function openView(next: StaffView) {
    drawer.current?.close();
    if (next === view) return;
    if (next === "estimates") setEstimatesOpened(true);
    focusHeading.current = true;
    setStaffView(next);
  }

  function openEstimate(path: string) {
    if (estimatePath && estimatePath !== path && !window.confirm("Open this quote? Any unsaved edits in the current worksheet will be discarded.")) return;
    setEstimatePath(path);
    openView("estimates");
  }

  async function review(booking: StaffBooking, decision: "approved" | "declined") {
    if (!functions || reviewing) return;
    const decline = decision === "declined";
    const date = booking.moveDate?.toDate?.().toLocaleDateString() ?? "date pending";
    if (decline && !window.confirm(
      `Decline the move for ${booking.fullName ?? "this customer"} (${date}) and refund the full ${deposit} deposit? This decision cannot be undone.`
    )) return;
    setReviewing(`${booking.ownerUid}:${booking.id}`);
    setReviewMessage("");
    try {
      const result = await httpsCallable<unknown, { refundStatus?: string }>(functions, "reviewBookingAvailability")({
        uid: booking.ownerUid, bookingId: booking.id, decision, confirmRefund: decline
      });
      setReviewMessage(!decline ? "Booking approved." : result.data.refundStatus === "queued"
        ? "Booking declined. The " + deposit + " refund is queued."
        : "Booking declined. Check the refund status before taking further action.");
    } catch (error) {
      setReviewMessage((error as { code?: string })?.code === "functions/failed-precondition"
        ? "Check the current booking and payment in Stripe before trying again."
        : "We couldn’t verify this decision. Refresh the booking list to check its status.");
    } finally {
      setReviewing(null);
    }
  }

  const retryLists = () => setReloadLists((value) => value + 1);
  const bookingPanel = <section className="staff-panel" aria-labelledby="staff-booking-heading">
    <h2 id="staff-booking-heading">Awaiting availability approval</h2>
    {bookingState === "loading" && <p role="status">Loading pending bookings…</p>}
    {bookingState === "error" && <p role="status">We could not load pending bookings. <button className="text-button" onClick={retryLists} type="button">Try again</button></p>}
    {bookingState === "ready" && (bookings.length ? <ul className="record-list">
      {bookings.map((booking) => {
        const key = `${booking.ownerUid}:${booking.id}`;
        const date = booking.moveDate?.toDate?.().toLocaleDateString(undefined, { dateStyle: "medium" });
        return <li key={key}>
          <div className="staff-record">
            <strong>{booking.fullName ?? "Customer"}</strong>
            <small>{booking.origin ?? "Origin"} → {booking.destination ?? "Destination"}</small>
            <small>{date ?? "Move date pending"} · {booking.arrivalWindow ?? "Arrival window pending"}</small>
            {booking.paymentStatus === "paid" && <span className="staff-payment">Deposit paid</span>}
          </div>
          <div className="admin-booking-actions">
            <button className="button button-small button-primary" disabled={!!reviewing} onClick={() => void review(booking, "approved")} type="button">Approve</button>
            <button className="button button-small button-outline" disabled={!!reviewing} onClick={() => void review(booking, "declined")} type="button">Decline &amp; refund $250</button>
            {reviewing === key && <small>Saving…</small>}
          </div>
        </li>;
      })}
    </ul> : <p>No paid bookings are awaiting review.</p>)}
    <div className="staff-review-status" role="status">{reviewMessage}</div>
    {refundState === "error" && <p role="alert">We could not load refunds. <button className="text-button" onClick={retryLists} type="button">Try again</button></p>}
    {refundState === "ready" && refunds.length > 0 && <div className="staff-refunds">
      <h3>Open deposit refunds ({refunds.length})</h3>
      <ul className="record-list">
        {refunds.map(refund => <li key={refund.id}>
          <div className="staff-record">
            <strong>{refund.title}</strong>
            <small>{refund.message}</small>
          </div>
        </li>)}
      </ul>
    </div>}
  </section>;

  const activityPanel = <section className="staff-panel" aria-labelledby="staff-activity-heading">
    <h2 id="staff-activity-heading">{view === "activity" ? "Latest updates" : "Recent activity"}</h2>
    {alertState === "loading" && <p role="status">Loading recent activity…</p>}
    {alertState === "error" && <p role="status">We could not load recent staff activity. <button className="text-button" onClick={retryLists} type="button">Try again</button></p>}
    {alertState === "ready" && (alerts.length ? <ul className="record-list">
      {alerts.map((alert) => {
        const quotePath = quotePathForAlert(alert.id);
        const date = alert.createdAt?.toDate?.();
        return <li key={alert.id}>
          <div className="staff-record">
            {date && <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>}
            <strong>{alert.title ?? "New activity"}</strong>
            {alert.message && <small>{alert.message}</small>}
            {quotePath && <StaffQuoteDetails path={quotePath} onEstimate={() => openEstimate(quotePath)} />}
          </div>
        </li>;
      })}
    </ul> : <p>New quote requests and paid bookings will appear here.</p>)}
  </section>;

  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Header user={user} leading={<button
      className="staff-menu-toggle" type="button" aria-label="Open staff menu" aria-haspopup="dialog"
      aria-controls="staff-menu" aria-expanded={drawerOpen} onClick={() => {
        drawer.current?.showModal();
        setDrawerOpen(true);
      }}
    ><span className="staff-menu-icon" aria-hidden="true" /></button>} />
    <dialog className="staff-drawer" id="staff-menu" ref={drawer} aria-labelledby="staff-menu-title"
      onClose={() => setDrawerOpen(false)} onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
          event.currentTarget.close();
        }
      }}>
      <div className="staff-drawer__top">
        <strong id="staff-menu-title">Staff workspace</strong>
        <button className="staff-menu-toggle" type="button" onClick={() => drawer.current?.close()} aria-label="Close staff menu">×</button>
      </div>
      <nav aria-label="Staff navigation">
        {(Object.entries(staffSections) as [StaffView, string][]).map(([id, label]) =>
          (id !== "newsletter" || isAdmin) && <button key={id} type="button"
            aria-current={view === id ? "page" : undefined} onClick={() => openView(id)}>{id === "overview" ? "Overview" : label}</button>
        )}
      </nav>
      <div className="staff-drawer__account">
        <p><strong>{isAdmin ? "Administrator" : "Staff"}</strong><small>{user.email}</small></p>
        <a href="/settings">Account settings</a>
        <a href="/">View public site <ArrowUpRight /></a>
      </div>
    </dialog>
    <main className="staff-dashboard" id="main-content">
      <div className="shell staff-dashboard__inner">
        <div className="staff-heading">
          <p className="eyebrow">Staff workspace</p>
          <h1 ref={heading} tabIndex={-1}>{staffSections[view]}</h1>
        </div>
        {view === "overview" && <div className="staff-shortcuts">
          <button className="staff-shortcut staff-shortcut--booking" type="button" onClick={() => openView("bookings")}>
            {bookingState === "ready" && <strong className="staff-shortcut__count">{bookings.length}</strong>}
            <strong>Bookings to review</strong>
            {bookingState !== "ready" && <small>{bookingState === "loading" ? "Loading queue…" : "Queue unavailable"}</small>}
            <ArrowUpRight />
          </button>
          <button className="staff-shortcut" type="button" onClick={() => openView("activity")}>
            <strong>Quote requests &amp; activity</strong>
            <small>Open recent requests and contact details</small>
            <ArrowUpRight />
          </button>
          <button className="staff-shortcut" type="button" onClick={() => openView("estimates")}>
            <strong>Quote worksheets</strong>
            <small>Resume call notes and export estimates</small>
            <ArrowUpRight />
          </button>
        </div>}
        {(view === "overview" || view === "bookings" || view === "activity") && (
          <div className={view === "overview" ? "staff-dashboard__grid" : "staff-dashboard__section"}>
            {(view === "overview" || view === "bookings") && bookingPanel}
            {(view === "overview" || view === "activity") && activityPanel}
          </div>
        )}
        {estimatesOpened && <div className="staff-panel staff-tool" hidden={view !== "estimates"}>
          <Suspense fallback={<p role="status">Loading quote worksheets…</p>}>
            <StaffEstimates path={estimatePath} open={setEstimatePath} />
          </Suspense>
        </div>}
        {view === "legal" && <div className="staff-panel staff-tool">
          <Suspense fallback={<p role="status">Loading the compliance checklist…</p>}><LegalChecklist /></Suspense>
        </div>}
        {view === "newsletter" && <div className="staff-panel staff-tool"><NewsletterAdmin user={user} region="us-west2" /></div>}
      </div>
    </main>
    <Footer />
  </>;
}

function Legal({ user, page }: { user: User | null; page: "terms" | "privacy" }) {
  const terms = page === "terms";
  return <><Header user={user} /><main className="legal-page shell" id="main-content"><a className="back-link" href="/"><span>←</span> Back home</a><p className="eyebrow">{terms ? "Booking terms" : "Privacy"}</p><h1>{terms ? "Clear terms for a considered move." : "Your move information stays private."}</h1>{terms ? <div className="legal-copy"><p>These booking terms explain how online requests and deposits work on A Moving Service’s website. They apply alongside the written details confirmed for your specific job.</p><section><h2>Labor only</h2><p>A Moving Service provides loading, unloading, and packing labor. You arrange the truck or container and its driver. We do not supply or drive trucks, transport belongings, or arrange transportation.</p></section><section><h2>Rates and deposit</h2><p>The starting labor rate is $125 per hour in total for two helpers, with a two-hour minimum. A $250 deposit reserves the first two hours and is applied to the final labor bill. The final balance reflects the services and time confirmed for the job.</p></section><section><h2>Availability approval</h2><p>Submitting payment does not automatically confirm a move. Every paid booking remains pending until A Moving Service reviews availability and confirms the requested date, arrival window, and scope.</p></section><section><h2>Changes and cancellations</h2><p>If we decline your booking because we’re unavailable, we refund the full $250 to your original payment method. If you cancel, your deposit is fully refundable with at least 48 hours’ notice. It is nonrefundable if you cancel less than 48 hours before your move. If details change, update your request as soon as possible so the scope and availability can be reviewed.</p></section><section><h2>Scope and final confirmation</h2><p>Move dates, access conditions, travel, parking, materials, and services outside the details submitted online can affect the final scope. Any confirmed arrangements are documented with the customer before work begins.</p></section><section><h2>Account and payment security</h2><p>Customer accounts are protected by Firebase Authentication. Deposits are processed through Stripe’s secure checkout; card numbers are not stored on this website.</p></section></div> : <div className="legal-copy"><p>This notice describes how A Moving Service uses information submitted through this website and customer account.</p><section><h2>Information collected</h2><p>We collect the contact information, move details, account details, and booking information you choose to provide. Payment cards are collected by Stripe during checkout, not by this website.</p></section><section><h2>How information is used</h2><p>Information is used to create and secure your account, prepare a quote, review booking availability, process your deposit, and manage your move request. Staff access is limited to approved, authenticated team members.</p></section><section><h2>Service providers</h2><p>Firebase provides authentication, database, and hosting services. Google reCAPTCHA helps identify automated traffic. Stripe processes payments. Each provider processes information as needed to provide its service.</p></section><section><h2>Optional analytics</h2><p>Optional Cloudflare Web Analytics counts visits on selected public pages only with your permission. It receives page addresses, referrers and browser performance data. Change your choice in Analytics settings at the bottom of the homepage. This browser stores your choice.</p></section><section><h2>Unfinished bookings</h2><p>If you start a booking before verifying your email, this browser keeps your form details for up to 24 hours so you can finish. Your password is never stored, and the saved copy is removed when you submit the booking or sign out.</p></section><section><h2>Security and retention</h2><p>Access to private customer records is restricted by authenticated account ownership and staff authorization. We retain information only as needed to operate move requests, meet operational obligations, and resolve booking questions.</p></section><section><h2>Your choices</h2><p>You can access your account to review your move requests and sign out at any time. For privacy and account requests, email contact@amovingservice.com.</p></section></div>}</main><Footer /></>;
}

function Contact({ user }: { user: User | null }) {
  return <><Header user={user} /><main className="legal-page shell contact-page" id="main-content"><p className="eyebrow">Contact A Moving Service</p><h1>Start with a conversation.</h1><p className="contact-page__lede">For move questions, booking support, or a quote request, call or email our team. We provide loading, unloading, and packing help in the {site.serviceArea}. You arrange the truck.</p><div className="contact-options"><a href={site.phoneHref}><small>Call</small><strong>{site.phoneDisplay}</strong></a><a href={`mailto:${site.email}`}><small>Email</small><strong>{site.email}</strong></a></div><p className="form-page__hint">You can also <a href="/quote">request a quote</a> or <a href="/book">reserve moving help online</a>.</p></main><Footer /></>;
}

function NewsletterPage({ user }: { user: User | null }) {
  return <><Header user={user} /><main className="shell legal-page" id="main-content">
    <h1>A Moving Service newsletter</h1>
    {user ? <NewsletterSubscription user={user} region="us-west2" /> : <a className="button button-primary" href="/login?next=newsletter">Sign in to subscribe</a>}
  </main><Footer /></>;
}

function App() {
  const user = useUser(); const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return <Admin />;
  if (path === "/newsletter") return <NewsletterPage user={user} />;
  if (path === "/quote") return <MovePage user={user} booking={false} />;
  if (path === "/book") return <MovePage user={user} booking />;
  if (path === "/login") return <Login user={user} />;
  if (path === "/account") return <Account user={user} />;
  if (path === "/moves") return <Account user={user} page="moves" />;
  if (path === "/settings") return <Settings user={user} />;
  if (path === "/contact") return <Contact user={user} />;
  if (path === "/terms") return <Legal user={user} page="terms" />;
  if (path === "/privacy") return <Legal user={user} page="privacy" />;
  return <><a className="skip-link" href="#main-content">Skip to content</a><Home user={user} /></>;
}

export default App;
