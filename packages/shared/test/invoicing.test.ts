import { describe, expect, test } from 'vitest';

import {
  amountInput,
  discountFromInput,
  isValidDiscount,
  isValidPayment,
  parseAmount,
  paymentOutcomeMessage,
  statutoryDiscount,
} from '../src/billing/payment_rules';
import { HealthRepository } from '../src/data/health_repository';
import { Invoice, InvoiceItem } from '../src/models/invoice';
import { fakeSupabase } from './support/fake_supabase';

// Billing at the desk: lines, discount, the payment dialog's checks, the
// message afterwards, and what is written. Totals are the database's; the
// app reads them and must not add them up differently.

const bill = (o: Partial<Record<string, unknown>> = {}) =>
  Invoice.fromJson({
    id: 'inv-1',
    clinic_id: 'c1',
    patient_id: 'chart-1',
    status: 'issued',
    subtotal: '2500.00',
    discount_amount: '500.00',
    total: '2000.00',
    amount_paid: '750.50',
    created_at: '2026-09-24T01:00:00Z',
    items: [
      { id: 'l1', description: 'Cleaning', quantity: 1, unit_price: '1000.00' },
      { id: 'l2', description: 'Filling', quantity: 3, unit_price: 500 },
    ],
    payments: [],
    ...o,
  });

describe('totals', () => {
  test('each line is quantity × unit price, and the lines make the subtotal', () => {
    const v = bill();
    expect(v.items.map((i) => i.amount)).toEqual([1000, 1500]);
    expect(v.items.reduce((s, i) => s + i.amount, 0)).toBe(v.subtotal);
    expect(new InvoiceItem('x', 'Crown', 2, 7499.5).amount).toBe(14999);
  });

  test('the balance is the total less what was paid, to the centavo', () => {
    const v = bill();
    expect(v.total).toBe(2000);
    expect(v.balance).toBeCloseTo(1249.5, 2);
    expect(v.isOpen).toBe(true);
  });

  test('a paid bill owes nothing and is not open', () => {
    const v = bill({ status: 'paid', amount_paid: '2000.00' });
    expect(v.balance).toBe(0);
    expect(v.isOpen).toBe(false);
  });
});

describe('amounts typed at the desk', () => {
  test('commas and the peso sign are fine; letters are not', () => {
    expect(parseAmount('₱1,250.50')).toBe(1250.5);
    expect(parseAmount(' 300 ')).toBe(300);
    expect(parseAmount('12a')).toBeNull();
    expect(parseAmount('1.2.3')).toBeNull();
    expect(parseAmount('')).toBeNull();
    expect(amountInput('₱1,2a3.4')).toBe('1,23.4');
  });

  test('an empty discount means none', () => {
    expect(discountFromInput('  ')).toBe(0);
    expect(discountFromInput('250')).toBe(250);
    expect(discountFromInput('abc')).toBeNull();
  });
});

describe('discounts', () => {
  test('from nothing up to the whole subtotal', () => {
    expect(isValidDiscount(0, 2500)).toBe(true);
    expect(isValidDiscount(2500, 2500)).toBe(true);
    expect(isValidDiscount(2500.01, 2500)).toBe(false);
    expect(isValidDiscount(-1, 2500)).toBe(false);
    expect(isValidDiscount(null, 2500)).toBe(false);
  });

  test('senior citizen and PWD: 20% of the subtotal, rounded to the centavo', () => {
    expect(statutoryDiscount(2500)).toBe(500);
    expect(statutoryDiscount(1234.56)).toBe(246.91);
    expect(statutoryDiscount(0)).toBe(0);
  });
});

describe('taking a payment', () => {
  test('something, and no more than is due', () => {
    expect(isValidPayment(1249.5, 1249.5)).toBe(true);
    expect(isValidPayment(100, 1249.5)).toBe(true);
    expect(isValidPayment(0, 1249.5)).toBe(false);
    expect(isValidPayment(1249.51, 1249.5)).toBe(false);
    expect(isValidPayment(null, 1249.5)).toBe(false);
  });

  test('tolerates float noise in the balance', () => {
    const due = 0.1 + 0.2; // 0.30000000000000004
    expect(isValidPayment(0.3, due)).toBe(true);
    expect(isValidPayment(0.3, 0.3 - 1e-12)).toBe(true);
  });

  test('the desk is told whether it is paid in full', () => {
    expect(paymentOutcomeMessage(1249.5, 1249.5)).toBe('Paid in full');
    expect(paymentOutcomeMessage(500, 1249.5)).toBe('₱500 received');
    expect(paymentOutcomeMessage(500, 2000, true)).toBe('₱500 received; ₱1,500 still owed');
    expect(paymentOutcomeMessage(2000, 2000, true)).toBe('Paid in full');
  });

  test('a payment is written against the bill, at the bill’s clinic', async () => {
    const fake = fakeSupabase(() => ({ data: null, error: null }));
    const repo = new HealthRepository(fake.client);
    const v = bill();
    await repo.recordPayment({ invoiceId: v.id, clinicId: v.clinicId, amount: 500, method: 'gcash', reference: '  GC-123 ', receiptNumber: ' 0042 ' });
    await repo.recordPayment({ invoiceId: v.id, clinicId: v.clinicId, amount: 100, method: 'cash', reference: null });
    expect(fake.inserts('payments')).toEqual([
      { invoice_id: 'inv-1', clinic_id: 'c1', amount: 500, method: 'gcash', reference: 'GC-123', receipt_number: '0042' },
      { invoice_id: 'inv-1', clinic_id: 'c1', amount: 100, method: 'cash', reference: null, receipt_number: null },
    ]);
  });

  test('removing a discount clears its reason and ID number', async () => {
    const fake = fakeSupabase(() => ({ data: null, error: null }));
    const repo = new HealthRepository(fake.client);
    await repo.setInvoiceDiscount('inv-1', { amount: 500, reason: ' Senior citizen ', idNumber: ' OSCA 1234 ' });
    await repo.setInvoiceDiscount('inv-1', { amount: 0, reason: 'Senior citizen', idNumber: 'OSCA 1234' });
    const updates = fake.queries.filter((q) => q.table === 'invoices').map((q) => q.calls.find((c) => c.method === 'update')?.args[0]);
    expect(updates).toEqual([
      { discount_amount: 500, discount_reason: 'Senior citizen', discount_id_number: 'OSCA 1234' },
      { discount_amount: 0, discount_reason: null, discount_id_number: null },
    ]);
    expect(fake.eqs('invoices', 'id')).toEqual(['inv-1', 'inv-1']);
  });
});
