export function roundHalfUp(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new TypeError('Expected safe integer values');
  }
  return Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
}

export function percentOf(amount, percent) {
  return roundHalfUp(amount * percent, 100);
}

export function sumLines(lines) {
  return lines.reduce((s, x) => s + x, 0);
}
