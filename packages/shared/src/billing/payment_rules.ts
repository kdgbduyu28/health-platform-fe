import { formatPeso } from '../models/money';

/// The rules the bill screen applies before it writes anything: what an
/// amount typed at the desk means, which discounts and payments it accepts,
/// and what it tells the desk afterwards. The totals themselves are the
/// database's (see models/invoice); nothing here adds up a bill.

/// A typed amount: commas and the peso sign allowed, nothing else.
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/,/g, '').replace(/₱/g, '').trim();
  if (cleaned === '' || !/^\d*\.?\d*$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isNaN(n) ? null : n;
}

/// Keeps only what an amount may contain while it is typed.
export function amountInput(text: string): string {
  return text.replace(/[^0-9.,]/g, '');
}

/// The discount typed into the discount dialog: empty means none (0).
export function discountFromInput(text: string): number | null {
  return text.trim() === '' ? 0 : parseAmount(text);
}

/// A discount may take a bill down to nothing, never below.
export function isValidDiscount(amount: number | null, subtotal: number): amount is number {
  return amount != null && amount >= 0 && amount <= subtotal;
}

/// The senior citizen and PWD discount: 20% of the subtotal, to the centavo.
export function statutoryDiscount(subtotal: number): number {
  return Math.round(subtotal * 0.2 * 100) / 100;
}

/// A payment must be something, and no more than is owed (a hair of
/// rounding allowed).
export function isValidPayment(amount: number | null, due: number): amount is number {
  return amount != null && amount > 0 && amount <= due + 0.001;
}

/// What the desk is told after recording [received] against [due]. When
/// [issuing], the bill was a draft issued and paid in one go, so a part
/// payment also says what is still owed.
export function paymentOutcomeMessage(received: number, due: number, issuing = false): string {
  if (received >= due) return 'Paid in full';
  return issuing ? `${formatPeso(received)} received; ${formatPeso(due - received)} still owed` : `${formatPeso(received)} received`;
}
