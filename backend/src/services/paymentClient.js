import { config } from '../config.js';
import { z } from 'zod';

const paymentResponseSchema = z.object({
  ok: z.literal(true),
  reference: z.string().min(1),
});

export async function charge(amount_cents, idempotency_key, stubMode) {
  if (!config.PAYMENT_URL) {
    return { reference: 'local-' + idempotency_key };
  }

  const maxAttempts = 3;
  const body = { amount_cents, idempotency_key };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.PAYMENT_TIMEOUT_MS);

    try {
      const response = await fetch(`${config.PAYMENT_URL}/charge`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'Idempotency-Key': idempotency_key,
          ...(stubMode ? { 'X-Stub-Mode': stubMode } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw Object.assign(new Error(`Payment provider error: ${response.status}`), {
          status: response.status === 402 ? 402 : 502,
          code: response.status === 402 ? 'PAYMENT_DECLINED' : 'PAYMENT_FAILED',
        });
      }

      let data;
      try {
        data = await response.json();
      } catch {
        throw Object.assign(new Error('Invalid JSON response from payment provider'), {
          status: 502,
          code: 'PAYMENT_FAILED',
        });
      }

      const parsed = paymentResponseSchema.safeParse(data);
      if (!parsed.success) {
        throw Object.assign(new Error('Invalid payment response structure'), {
          status: 502,
          code: 'PAYMENT_FAILED',
        });
      }

      return { reference: parsed.data.reference };
    } catch (e) {
      if (e.name === 'AbortError') {
        throw Object.assign(new Error('Payment provider timed out'), {
          status: 504,
          code: 'PAYMENT_TIMEOUT',
        });
      }

      if (e.status === 402 || (e.status && e.status < 500) || attempt === maxAttempts) {
        throw e.status
          ? e
          : Object.assign(new Error('Payment provider unavailable'), {
              status: 502,
              code: 'PAYMENT_FAILED',
            });
      }

      const backoff = Math.min(80 * Math.pow(2, attempt - 1) + Math.random() * 40, 400);
      await new Promise(r => setTimeout(r, backoff));
    } finally {
      clearTimeout(timer);
    }
  }
}
