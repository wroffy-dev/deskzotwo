import type { PaymentGatewayProvider } from "@prisma/client";

/**
 * Each pay-now gateway's name, as people see it. Kept apart from src/lib/collect/gateway-api.ts, which runs on the
 * server only, so the invoice page and the settings form can say which gateway a link is through.
 */
export const GATEWAY_NAMES: Record<PaymentGatewayProvider, string> = { RAZORPAY: "Razorpay", CASHFREE: "Cashfree", STRIPE: "Stripe" };
