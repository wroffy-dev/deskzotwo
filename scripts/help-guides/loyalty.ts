import { note, ol, p, perm, qa, runs, setting, task, ul } from "./_build";
import type { SeedGuide } from "./types";

/**
 * Loyalty & offers — written from src/app/(dashboard)/loyalty (the members list, a member's page, coupons and rewards,
 * settings), src/components/loyalty (the panel on a sales invoice, a member's page, the offers and settings screens),
 * src/actions/loyalty.ts and loyalty-bill.ts (who may see, redeem and change what), and src/lib/loyalty (how points
 * are earned, redeemed and expire, the limits on an offer, the birthday and anniversary codes, referrals).
 */
export const guide: SeedGuide = {
  slug: "help/loyalty",
  title: "Loyalty & offers",
  seo: {
    title: "Loyalty & offers: points, coupons, rewards and birthday offers",
    description: "How to run a loyalty programme in {siteName} — points on every paid bill, redeemed on the next, coupons and rewards with limits, birthday offers and referrals.",
    keywords: ["loyalty points", "coupon codes", "birthday offers"],
  },
  guide: {
    module: "loyalty",
    heading: "Loyalty & offers",
    summary: "Points on every paid bill, redeemed as money off the next; coupons and rewards with dates and limits; a code of their own for each customer's birthday and anniversary; and points for bringing a friend. Walk-in customers and companies alike.",
    purpose: [
      p("Loyalty & offers is the stamp card and the coupon book in one, kept on the customer's record. It works on your sales invoices, so a café, a salon or a shop runs it from the bills it already makes."),
      ul(
        runs({ b: "Points" }, " — a paid bill earns points at your rate. They come off a later bill as money, and expire after the time you choose."),
        runs({ b: "Coupons" }, " — a code a customer quotes at the counter, such as WELCOME10, with its dates, a limit on uses in all and a limit for each customer."),
        runs({ b: "Rewards" }, " — an offer bought with points: a free coffee for 200 points, say."),
        runs({ b: "Birthday and anniversary offers" }, " — a week before the day, each customer gets a code of their own, which an Automate rule can send them."),
        runs({ b: "Referrals" }, " — a customer's friend quotes their code; when the friend's first bill is paid, the customer earns points."),
      ),
      p("Everything comes off a bill before tax, as a discount spread over its lines, so the invoice, its e-invoice and your GST returns agree."),
    ],
    access: [
      p("Loyalty & offers is sold on its own, as an add-on. Once your plan has it, an admin installs it in Settings › Marketplace; until then nobody sees it anywhere."),
      p("Then three permissions decide who does what:"),
    ],
    permissions: [
      perm("section.loyalty", "Shows Loyalty under Marketing in the menu. Every role has it until an admin unticks it for one."),
      perm("loyalty.view", "Lets somebody see the members, their points and codes, and the coupons and rewards. Management, Sales and Accounts have it by default."),
      perm("loyalty.redeem", "Lets somebody take points, coupons and rewards off a draft invoice they can edit, give or take points by hand, and give a customer a personal code. Management, Sales and Accounts have it by default."),
      perm("loyalty.manage", "Lets somebody make and change coupons and rewards, and change the programme's settings. Management has it by default."),
    ],
    setup: [
      p(runs("Install it from ", { b: "Settings › Marketplace" }, ". It needs sales invoices, which come with it if they're not on yet.")),
      p(runs("Then open ", { b: "Marketing › Loyalty settings" }, " and check the rate: by default a bill earns 5 points for every ₹100, a point is worth 25 paise, and points last a year. The screen tells you what a ₹1,000 bill gives back.")),
      p(runs("Make your first coupon or reward under ", { b: "Marketing › Coupons & rewards" }, ". To send birthday offers, make the offer there, pick it in the settings, and add an Automate rule (see below).")),
      note("Bills paid before the programme started don't earn points. Every customer is a member from their first paid bill — there's no sign-up."),
    ],
    tasks: [
      task(
        "Redeem points on a bill",
        ol(
          "Make the sales invoice as usual and leave it a draft.",
          runs("On the invoice's page, find the ", { b: "Loyalty" }, " panel. It shows the customer's points and what they're worth."),
          runs("Under ", { b: "Redeem points" }, ", enter how many and select ", { b: "Redeem" }, "."),
        ),
        p("The bill's lines and total change at once. A customer needs a minimum number of points to redeem, and points can take off only part of a bill — both are in the settings."),
      ),
      task(
        "Apply a coupon or personal code",
        ol(
          runs("On a draft sales invoice, type the code under ", { b: "Coupon or personal code" }, " and select ", { b: "Apply" }, "."),
          "If the code can't be used — it has expired, run out, been used by this customer already, or the bill is below its minimum — the panel says why.",
        ),
        p("One code per bill. Points can be redeemed on the same bill as a code."),
      ),
      task(
        "Give a reward for points",
        ol(runs("On a draft sales invoice, choose it under ", { b: "A reward for their points" }, " and select ", { b: "Give" }, ". Its points are taken from the customer's balance.")),
      ),
      task(
        "Take something off again",
        p("While the bill is a draft, select the cross beside a line of the Loyalty panel. Points go back to the customer, and the use of a coupon is given back. If the bill is cancelled, deleted or moved to another customer, the same happens by itself."),
      ),
      task(
        "Look up a customer",
        ol(
          runs("Open ", { b: "Marketing › Loyalty" }, " and search by name or phone number."),
          "Open a customer to see their points, every point earned and spent, their codes, their birthday and anniversary, and who referred them.",
        ),
      ),
      task(
        "Give or take points by hand",
        ol(runs("On a customer's page, under ", { b: "Give or take points" }, ", enter the points (minus to take), say why, and save. It's recorded with your name.")),
      ),
      task(
        "Send a birthday offer",
        ol(
          runs("Make the offer under ", { b: "Marketing › Coupons & rewards" }, " — a coupon with no code of its own is given only as personal codes."),
          runs("In ", { b: "Marketing › Loyalty settings" }, ", pick it under ", { b: "On a birthday" }, "."),
          runs("Add the customer's birthday on their page, under ", { b: "Birthday and anniversary" }, "."),
          runs("In Automate, make a rule on ", { b: "A customer's birthday is coming up" }, " that sends a message, and put {{trigger.offer.code}} in it."),
        ),
        p("A week before the day, each customer with a birthday gets a code of their own, once a year, valid for the days the offer gives personal codes."),
      ),
      task(
        "Refer a friend",
        ol(
          "Each member has a referral code on their page. They give it to a friend.",
          runs("On the friend's page, enter it under ", { b: "Referred by (their friend's code)" }, " before their first bill is paid."),
        ),
        p("When the friend's first bill is paid, the customer who referred them earns the referral points — and the friend a welcome bonus, if you give one."),
      ),
    ],
    settings: [
      setting("Loyalty & offers", "Settings › Loyalty & offers", p("Points for every ₹100 of a paid bill, what a point is worth, the fewest points that can be redeemed, how much of a bill points may pay, how long points last, the points for a referral, and the birthday and anniversary offers.")),
      setting(
        "Each coupon or reward",
        "Marketing › Coupons & rewards",
        ul(
          "A percent or an amount off, with a cap on a percent, and a minimum bill before tax.",
          "The dates it can be used between.",
          "How many times it can be used in all, and by one customer.",
          "How long a personal code for it lasts.",
          "On or off.",
        ),
      ),
    ],
    faq: [
      qa("I don't see Loyalty in the menu.", p("It's an add-on: your plan needs it, and an admin installs it in Settings › Marketplace. If it's installed, your role may have had the Loyalty section hidden in Settings › Roles & Permissions.")),
      qa("Why didn't this bill earn points?", p("A sales invoice earns when it's paid in full, on its value before tax (in rupees, for a bill in another currency). A bill paid before the programme started doesn't, nor does one partly written off. If a payment came in late, the points follow within a day.")),
      qa("The customer paid, then the payment was taken back.", p("The points the bill earned are taken back too — those the customer hasn't spent yet.")),
      qa("Why can't I redeem on this bill?", p("Points and offers go on a draft sales invoice in rupees. Once a bill is sent, approved or paid, what's on it stays.")),
      qa("Do points change the GST?", p("Yes, as any discount does: the value they take off comes off the lines before tax, so the tax is on what the customer pays.")),
    ],
    related: ["sales_documents", "automate", "receivables"],
  },
};
