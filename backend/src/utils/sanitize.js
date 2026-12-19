export function sanitizeText(value, max = 1000) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '') // Strip HTML tags
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') // Strip control chars
    .trim()
    .slice(0, max);
}
