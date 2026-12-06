"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { deliveryFor, rupees, type SiteData } from "@/lib/sites/studio/data";
import { newPlaceKey, ORDER_PATH } from "@/lib/sites/order-form";
import { siteHref } from "@/components/sites/studio/href";
import { BagLines, useDemo, type BagLine } from "@/components/sites/studio/demo/store";
import { placeOnSite } from "@/components/sites/studio/demo/place";
import { Confirmation, DemoNote, demoReference, emailLike, Field, focusFirstError, SendError, Summary, tenDigits, UpdatesConsent, type Errors } from "@/components/sites/studio/demo/form";

/**
 * A shop's checkout. Contact, delivery address, delivery method and a payment choice, with the order summary beside
 * them.
 *
 *   · On a demo, placing the order shows a sample confirmation and empties the bag: no payment is taken, no card
 *     number is ever asked for, nothing is emailed and no order is written anywhere.
 *   · On a published site that takes orders (Website › Settings), it sends the order to the site's host
 *     (src/lib/sites/order-form.ts), which works the prices out again and makes the order in the workspace. Paying
 *     online goes on to the business's own payment page; no card number is ever asked for here.
 *   · On a published site that doesn't, it says so and how to order instead.
 */

const PAYMENTS = [
  { id: "upi", label: "UPI", hint: "Pay from any UPI app" },
  { id: "card", label: "Card", hint: "Debit or credit card" },
  { id: "cod", label: "Cash on delivery", hint: "Pay when it arrives" },
] as const;

/** A published site's: paying online covers UPI and cards alike, on the business's payment page. */
const LIVE_PAYMENTS = [
  {
    id: "online",
    label: "Pay online",
    hint: "UPI, card or net banking, on the next page",
  },
  { id: "cod", label: "Cash on delivery", hint: "Pay when it arrives" },
] as const;

const SAMPLE = {
  name: "Asha Menon",
  email: "asha@example.com",
  phone: "90000 00000",
  line1: "Flat 4B, 12 Sample Street",
  city: "Pune",
  pin: "411001",
};

type Form = typeof SAMPLE;
const EMPTY: Form = {
  name: "",
  email: "",
  phone: "",
  line1: "",
  city: "",
  pin: "",
};

type Placed = {
  reference: string;
  real: boolean;
  payUrl: string | null;
  lines: BagLine[];
  subtotal: number;
  delivery: number;
  method: string;
  payment: string;
  form: Form;
  updates: boolean;
};

export function Checkout({ heading, note, data, shopHref, place }: { heading: string; note: string; data: Pick<SiteData, "shipping" | "business">; shopHref: string; place: { page: string; section: string } }) {
  const demo = useDemo();
  const uid = useId();
  const root = useRef<HTMLFormElement>(null);
  const takes = demo.mode === "live" && demo.takes.orders;
  const payments = takes ? LIVE_PAYMENTS.filter((p) => p.id !== "online" || demo.takes.onlinePay) : PAYMENTS;
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [method, setMethod] = useState(data.shipping.methods[0]?.id ?? "");
  const [payment, setPayment] = useState<string>(payments[0]!.id);
  const [updates, setUpdates] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState("");
  const [placed, setPlaced] = useState<Placed | null>(null);
  // When the form was shown, and this checkout's key: the same key sent twice is one order (a retry, a double click).
  const shownAt = useRef(0);
  const placeKey = useRef("");
  useEffect(() => {
    shownAt.current = Date.now();
  }, []);
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const delivery = deliveryFor(data, demo.subtotal, method);
  const total = demo.subtotal + delivery;

  if (placed)
    return (
      <Confirmation
        title={placed.payUrl ? "Your order is placed — pay to confirm it" : "Thank you — your order is placed"}
        reference={placed.reference}
        notDone={placed.real ? undefined : "This was a demo with sample data. Nothing was charged, no email or message was sent, and no order was created."}
        after={
          placed.real
            ? `${placed.payUrl ? "Pay on the next page, by UPI, card or net banking. " : ""}${placed.updates ? "We'll send you updates about it on WhatsApp. " : "Keep the reference to ask about your order. "}${data.business.phone ? `Questions? Call ${data.business.phone}.` : ""}`
            : undefined
        }
        actions={
          placed.payUrl ? (
            <>
              <a href={placed.payUrl} rel="noopener" className="studio-btn">
                <Lock className="h-4 w-4" aria-hidden="true" /> Pay {rupees(placed.subtotal + placed.delivery)}
              </a>
              <a href={siteHref(demo.base, shopHref)} className="studio-btn-2">
                Continue shopping
              </a>
            </>
          ) : (
            <a href={siteHref(demo.base, shopHref)} className="studio-btn">
              Continue shopping
            </a>
          )
        }
      >
        <ul className="space-y-1 text-sm">
          {placed.lines.map((l) => (
            <li key={l.key} className="flex justify-between gap-3">
              <span>
                {l.qty} × {l.name}
                {l.summary && <span className="text-[var(--s-muted)]"> · {l.summary}</span>}
              </span>
              <span className="tabular-nums">{rupees(l.unit * l.qty)}</span>
            </li>
          ))}
        </ul>
        <Summary
          rows={[
            ["Delivery", `${placed.method} · ${placed.delivery ? rupees(placed.delivery) : "Free"}`],
            ["Payment", placed.payment],
            ["Total", rupees(placed.subtotal + placed.delivery)],
            ["Deliver to", `${placed.form.name}, ${placed.form.line1}, ${placed.form.city} ${placed.form.pin}`],
          ]}
        />
      </Confirmation>
    );

  if (demo.lines.length === 0)
    return (
      <div className="space-y-4 py-10 text-center">
        <p className="studio-h text-2xl">Your bag is empty</p>
        <p className="text-[var(--s-muted)]">Add something from the shop, then come back here.</p>
        <a href={siteHref(demo.base, shopHref)} className="studio-btn">
          Go to the shop
        </a>
      </div>
    );

  async function send() {
    setSending(true);
    setFailure("");
    placeKey.current ||= newPlaceKey();
    const got = await placeOnSite(
      siteHref(demo.base, ORDER_PATH),
      {
        kind: "delivery",
        page: place.page,
        section: place.section,
        lines: demo.lines.map((l) => ({
          product: l.productId,
          qty: l.qty,
          choices: l.choices,
        })),
        name: form.name,
        phone: form.phone,
        email: form.email,
        address: { line1: form.line1, city: form.city, pin: form.pin },
        method,
        pay: payment === "online" ? "online" : "cod",
        updates,
        key: placeKey.current,
        seen: total,
      },
      shownAt.current,
    );
    setSending(false);
    if (!got.ok) {
      if (got.errors && Object.keys(got.errors).length) {
        setErrors(got.errors);
        focusFirstError(root.current);
      }
      // Only the prices changed: the bag takes them, and the visitor checks the new total and places it again.
      if (got.units && got.units.length === demo.lines.length) demo.reprice(Object.fromEntries(demo.lines.map((l, i) => [l.key, got.units![i]!])));
      setFailure(got.message);
      demo.announce(got.message);
      return;
    }
    const m = data.shipping.methods.find((x) => x.id === method);
    setPlaced({
      reference: got.reference,
      real: true,
      payUrl: got.payUrl ?? null,
      lines: demo.lines,
      subtotal: demo.subtotal,
      delivery,
      method: m?.label ?? "Delivery",
      payment: payments.find((p) => p.id === payment)?.label ?? "",
      form,
      updates,
    });
    placeKey.current = "";
    demo.clear();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (demo.mode === "edit" || sending) return;
    const next: Errors = {};
    if (!form.name.trim()) next.name = "Enter the name to deliver to.";
    if (!emailLike(form.email)) next.email = "Enter an email address, like name@example.com.";
    if (!tenDigits(form.phone)) next.phone = "Enter a 10-digit mobile number.";
    if (!form.line1.trim()) next.line1 = "Enter the street address.";
    if (!form.city.trim()) next.city = "Enter the town or city.";
    if (!/^\d{6}$/.test(form.pin.trim())) next.pin = "Enter the 6-digit PIN code.";
    setErrors(next);
    if (Object.keys(next).length) {
      demo.announce(`${Object.keys(next).length} things to fix before placing the order.`);
      focusFirstError(root.current);
      return;
    }
    if (takes) return void send();
    const m = data.shipping.methods.find((x) => x.id === method);
    setPlaced({
      reference: demoReference(),
      real: false,
      payUrl: null,
      lines: demo.lines,
      subtotal: demo.subtotal,
      delivery,
      method: m?.label ?? "Delivery",
      payment: PAYMENTS.find((p) => p.id === payment)?.label ?? "",
      form,
      updates,
    });
    demo.clear();
  }

  // A published site that doesn't take orders: the form is shown, and can't be used.
  const live = demo.mode === "live" && !takes;
  return (
    <form ref={root} onSubmit={submit} noValidate className="grid gap-10 @5xl:grid-cols-[1fr_24rem] @5xl:gap-16">
      <div className="space-y-10">
        <h1 className="studio-h text-4xl @3xl:text-5xl">{heading}</h1>
        {live ? (
          <DemoNote>
            Online orders aren&apos;t open yet. To order, call {data.business.phone || "us"}
            {data.business.email ? ` or write to ${data.business.email}` : ""}.
          </DemoNote>
        ) : takes ? null : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <DemoNote>A demo checkout. Use the sample details; nothing is charged or sent.</DemoNote>
            <button type="button" className="studio-btn-2 !min-h-11 text-sm" onClick={() => (setForm(SAMPLE), setErrors({}))}>
              Fill with sample details
            </button>
          </div>
        )}

        <fieldset className="space-y-4" disabled={live}>
          <legend className="studio-h mb-4 text-2xl">Contact</legend>
          <Field id={`${uid}-email`} label="Email" type="email" inputMode="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email} />
          <Field id={`${uid}-phone`} label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} error={errors.phone} hint="For the delivery partner." />
        </fieldset>

        <fieldset className="space-y-4" disabled={live}>
          <legend className="studio-h mb-4 text-2xl">Delivery address</legend>
          <Field id={`${uid}-name`} label="Full name" autoComplete="name" value={form.name} onChange={set("name")} error={errors.name} />
          <Field id={`${uid}-line1`} label="Flat, building and street" autoComplete="street-address" value={form.line1} onChange={set("line1")} error={errors.line1} />
          <div className="grid gap-4 @3xl:grid-cols-2">
            <Field id={`${uid}-city`} label="Town or city" autoComplete="address-level2" value={form.city} onChange={set("city")} error={errors.city} />
            <Field id={`${uid}-pin`} label="PIN code" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={form.pin} onChange={set("pin")} error={errors.pin} />
          </div>
        </fieldset>

        {data.shipping.methods.length > 0 && (
          <fieldset className="space-y-3" disabled={live}>
            <legend className="studio-h mb-4 text-2xl">Delivery</legend>
            {data.shipping.methods.map((m) => {
              const price = deliveryFor(data, demo.subtotal, m.id);
              return (
                <label key={m.id} className={`studio-option ${method === m.id ? "studio-option-on" : ""}`}>
                  <input type="radio" name={`${uid}-method`} checked={method === m.id} onChange={() => setMethod(m.id)} className="h-4 w-4 accent-[var(--s-accent)]" />
                  <span className="flex-1">
                    <span className="block font-medium">{m.label}</span>
                    <span className="block text-sm text-[var(--s-muted)]">{m.eta}</span>
                  </span>
                  <span className="tabular-nums">{price ? rupees(price) : "Free"}</span>
                </label>
              );
            })}
          </fieldset>
        )}

        <fieldset className="space-y-3" disabled={live}>
          <legend className="studio-h mb-1 text-2xl">Payment</legend>
          <p className="mb-3 text-sm text-[var(--s-muted)]">
            {takes ? "Card and bank details are only ever asked for on the payment page, never here." : "You'd pay on the next screen. In this demo there is no next screen and no card details are asked for."}
          </p>
          {payments.map((p) => (
            <label key={p.id} className={`studio-option ${payment === p.id ? "studio-option-on" : ""}`}>
              <input type="radio" name={`${uid}-pay`} checked={payment === p.id} onChange={() => setPayment(p.id)} className="h-4 w-4 accent-[var(--s-accent)]" />
              <span className="flex-1">
                <span className="block font-medium">{p.label}</span>
                <span className="block text-sm text-[var(--s-muted)]">{p.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset disabled={live}>
          <legend className="sr-only">Updates</legend>
          <UpdatesConsent id={`${uid}-updates`} checked={updates} onChange={setUpdates}>
            Send me updates about this order on WhatsApp.
          </UpdatesConsent>
        </fieldset>
      </div>

      <aside className="h-fit space-y-4 rounded-[var(--r)] bg-[var(--s-card)] p-5 @5xl:sticky @5xl:top-28" aria-label="Order summary">
        <h2 className="studio-h text-2xl">Your order</h2>
        <BagLines />
        <Summary
          rows={[
            ["Subtotal", rupees(demo.subtotal)],
            ["Delivery", delivery ? rupees(delivery) : "Free"],
          ]}
        />
        <div className="flex items-baseline justify-between border-t border-[var(--s-line)] pt-3 text-lg">
          <span>Total</span>
          <span className="tabular-nums" aria-live="polite">
            {rupees(total)}
          </span>
        </div>
        {failure && <SendError>{failure}</SendError>}
        <button type="submit" disabled={live || sending} aria-busy={sending || undefined} className="studio-btn w-full disabled:cursor-not-allowed disabled:opacity-50">
          <Lock className="h-4 w-4" aria-hidden="true" />{" "}
          {live ? "Online orders open soon" : sending ? "Placing your order…" : takes && payment === "online" ? `Go to payment · ${rupees(total)}` : `Place order · ${rupees(total)}`}
        </button>
        {note && <p className="text-xs text-[var(--s-muted)]">{note}</p>}
      </aside>
    </form>
  );
}
