# Loyalty & offers — Deskzo

Loyalty & offers is a loyalty programme kept on your sales invoices: points on every paid bill, redeemed as money off the next one, coupons and rewards with dates and limits, a personal code for each customer's birthday and anniversary, and points for bringing a friend. It works for walk-in customers and companies alike. Loyalty & offers is an add-on, sold separately: it is not part of Deskzo One. [PRICING: to be filled by Deskzo team]

## Q: What is Loyalty & offers in Deskzo?
A: It is the stamp card and the coupon book in one, kept on the customer's record. A café, a salon, a shop or a garage runs it from the sales invoices it already makes:
- **Points**: a paid bill earns points at your rate. They come off a later bill as money, and expire after the time you choose.
- **Coupons**: a code a customer quotes at the counter, such as WELCOME10, with its dates, a limit on uses in all and a limit for each customer.
- **Rewards**: an offer bought with points, such as a free coffee for 200 points.
- **Birthday and anniversary offers**: a week before the day, each customer gets a code of their own, which an Automate workflow can send them.
- **Referrals**: a customer's friend quotes their code. When the friend's first bill is paid, the customer earns points.

## Q: I can't see Loyalty in my menu. Why?
A: Ask your admin to check three things:
1. Your company's plan must include the Loyalty & offers add-on. Settings → Marketplace says "Not in your plan" if it doesn't.
2. Somebody who can change settings must install it in Settings → Marketplace. Until then nobody sees it anywhere.
3. Your role must have the **Marketing › Loyalty & offers** section ticked in Settings → Roles & Permissions.

## Q: Which permissions does Loyalty & offers use?
A: Three, plus the menu section:
- **See loyalty points and offers**: see members, their points and codes, and the coupons and rewards. Management, Sales and Accounts have it by default.
- **Take points and offers off a bill**: redeem points, coupons and rewards on a draft invoice you can edit, note a birthday or a referrer, and see the counter's tools. Management, Sales and Accounts have it by default.
- **Run the loyalty programme**: make and change coupons and rewards, change the programme's settings, give or take points by hand, and give a customer a personal code. Management has it by default.
Until the module is installed, these permissions are not shown in the role editor.

## Q: How do I set it up?
A: 1. Install it from Settings → Marketplace. Sales invoices come with it if they are not on yet.
2. Open Marketing → Loyalty settings and check the rate. By default a bill earns 5 points for every ₹100 before tax, a point is worth 25 paise, at least 100 points are needed to redeem, points can pay at most half a bill, and points last 365 days. The screen tells you what a ₹1,000 bill gives back.
3. Make your first coupon or reward in Marketing → Coupons & rewards.
Every customer becomes a member with their first paid bill. There is no sign-up. Bills paid before the programme started don't earn points.

## Q: How do customers earn points?
A: Automatically. When a sales invoice is paid in full, it earns points on its value before tax, at your rate, in whole points rounded down. A bill in another currency earns on its value in rupees. If a payment is taken back, the points the bill earned are taken back too, those not yet spent. A payment that came in late earns within a day.

## Q: How do I redeem points on a bill?
A: 1. Make the sales invoice as usual and leave it as a draft.
2. On the invoice's page, find the **Loyalty** panel. It shows the customer's points and what they are worth.
3. Under **Redeem points**, enter how many and click **Redeem**.
The bill's lines and total change straight away. Points can only go on a draft sales invoice in rupees.

## Q: How do I apply a coupon or a personal code?
A: On a draft sales invoice, type the code under **Coupon or personal code** in the Loyalty panel and click **Apply**. If it can't be used, the panel says why: it has expired, it has been used as many times as it can be, this customer has already used it, or the bill is below its minimum. One code goes on a bill. Points can be redeemed on the same bill as a code.

## Q: How do I give a reward for points?
A: On a draft sales invoice, choose the reward under **A reward for their points** in the Loyalty panel and click **Give**. Its points are taken from the customer's balance.

## Q: How do I take points or a coupon off a bill again?
A: While the bill is a draft, click the cross beside the line in the Loyalty panel. The points go back to the customer, and the coupon's use is given back. If the bill is cancelled, deleted or moved to another customer, the same happens by itself.

## Q: How do I make a coupon?
A: You need **Run the loyalty programme**.
1. Go to Marketing → Coupons & rewards and click **New**.
2. Pick **Coupon**, give it a **Name** and a **Code**, such as WELCOME10. Leave the code empty for an offer only given as personal codes, such as a birthday treat.
3. Under **Takes off**, choose a percent or an amount. For a percent, you can set **At most (₹)**.
4. Optionally set **Bill of at least**, **From**, **Until**, **Uses in all** and **Uses by one customer**.
5. Click **Save**.

## Q: How do birthday and anniversary offers work?
A: 1. Make the offer in Marketing → Coupons & rewards. A coupon with no code of its own is given only as personal codes.
2. In Marketing → Loyalty settings, pick it under **On a birthday** (or **On an anniversary**).
3. Add the customer's birthday on their loyalty page under **Birthday and anniversary**.
4. In Automate, make a workflow on the trigger **A customer's birthday is coming up** that sends a message, and put {{trigger.offer.code}} in it.
A week before the day, each customer with a birthday gets a code of their own, once a year. It lasts the number of days set on the offer, counted from the birthday.

## Q: How do referrals work?
A: Every member has a referral code on their loyalty page. When a friend comes in, enter the code on the friend's page under **Referred by (their friend's code)**, before the friend's first bill is paid. When that first bill is paid, the customer who referred them earns the referral points (100 by default). You can also give the friend welcome points in Marketing → Loyalty settings.

## Q: Do points and coupons change the GST on a bill?
A: Yes, as any discount shown on the invoice does. Points, coupons and rewards come off the lines before tax, spread over the lines in proportion to their value, so the tax is on what the customer pays. The invoice, its e-invoice and the GST returns agree. Freight is never discounted.

## Q: Do points expire?
A: Yes, after the days set in Marketing → Loyalty settings (365 by default). Points that expire soonest are spent first. Set the days to 0 for points that never expire.

## Q: Can I give a customer points by hand?
A: Yes, with **Run the loyalty programme**. On the customer's loyalty page, under **Give or take points**, enter the points (a minus number to take them away), say why, and click **Save**. It is recorded with your name.

## Q: Why didn't this bill earn points?
A: Check these:
- It must be a sales invoice, paid in full. A bill partly written off doesn't earn.
- Bills paid before the programme started don't earn.
- The Loyalty & offers module must be installed and in your plan.
A payment that came in late earns within a day.
