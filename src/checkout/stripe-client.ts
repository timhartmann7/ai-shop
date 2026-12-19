import Stripe from "stripe";

/** Сессия Checkout — только поля, которые нужны магазину. */
export type CheckoutSession = {
  id: string;
  url: string | null;
  status: string | null;
  paymentStatus: string;
  amountTotal: number | null;
  clientReferenceId: string | null;
};

/**
 * То, что магазину нужно от Stripe. В приложении — настоящий Stripe (`stripeCheckoutClient`), в тестах и eval —
 * заглушка: `npm run check` не ходит в сеть.
 */
export type StripeCheckoutClient = {
  createSession(
    params: Stripe.Checkout.SessionCreateParams,
  ): Promise<CheckoutSession>;
  retrieveSession(id: string): Promise<CheckoutSession>;
  expireSession(id: string): Promise<void>;
  /** Купон с постоянным id; создаётся при первом обращении. Возвращает id купона. */
  ensureCoupon(coupon: {
    id: string;
    name: string;
    amountOffCents: number;
    currency: string;
  }): Promise<string>;
};

export class CheckoutNotConfiguredError extends Error {
  constructor() {
    super("STRIPE_SECRET_KEY не задан: оплата не настроена");
    this.name = "CheckoutNotConfiguredError";
  }
}

function toSession(session: Stripe.Checkout.Session): CheckoutSession {
  return {
    id: session.id,
    url: session.url,
    status: session.status,
    paymentStatus: session.payment_status,
    amountTotal: session.amount_total,
    clientReferenceId: session.client_reference_id,
  };
}

/** Настоящий Stripe. Ключ проверяется при первом вызове, чтобы без ключа сайт работал, а оплата — нет. */
export function stripeCheckoutClient(
  secretKey: string | undefined,
): StripeCheckoutClient {
  let client: Stripe | undefined;
  const stripe = () => {
    if (!secretKey) {
      throw new CheckoutNotConfiguredError();
    }
    client ??= new Stripe(secretKey, { maxNetworkRetries: 1, timeout: 20_000 });
    return client;
  };
  const coupons = new Set<string>();

  return {
    async createSession(params) {
      return toSession(await stripe().checkout.sessions.create(params));
    },
    async retrieveSession(id) {
      return toSession(await stripe().checkout.sessions.retrieve(id));
    },
    async expireSession(id) {
      await stripe().checkout.sessions.expire(id);
    },
    async ensureCoupon({ id, name, amountOffCents, currency }) {
      if (coupons.has(id)) {
        return id;
      }
      try {
        await stripe().coupons.retrieve(id);
      } catch (error) {
        if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
          throw error;
        }
        await stripe().coupons.create({
          id,
          name,
          amount_off: amountOffCents,
          currency: currency.toLowerCase(),
          duration: "once",
        });
      }
      coupons.add(id);
      return id;
    },
  };
}
