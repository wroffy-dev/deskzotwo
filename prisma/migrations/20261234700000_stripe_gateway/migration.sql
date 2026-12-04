-- Stripe as a third pay-now gateway (owner, 4 Dec 2026 — src/lib/collect/stripe.ts): a business's own Stripe account,
-- beside Razorpay and Cashfree. Nothing else changes: a Stripe gateway is a payment_gateways row like the others.
ALTER TYPE "PaymentGatewayProvider" ADD VALUE IF NOT EXISTS 'STRIPE';
