import { config } from '../config.js';
import { z } from 'zod';

const emailResponseSchema = z.object({
  ok: z.boolean().optional(),
});

export async function sendEmail(to, subject, text, stubMode) {
  if (!config.EMAIL_URL) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.EMAIL_TIMEOUT_MS);

  try {
    const response = await fetch(`${config.EMAIL_URL}/send`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(stubMode ? { 'X-Stub-Mode': stubMode } : {}),
      },
      body: JSON.stringify({ to, subject, text }),
      signal: controller.signal,
    });

    if (response.ok) {
      try {
        const data = await response.json();
        emailResponseSchema.safeParse(data);
      } catch {}
    }
  } catch {
    // Non-blocking: email failure never fails caller
  } finally {
    clearTimeout(timer);
  }
}
