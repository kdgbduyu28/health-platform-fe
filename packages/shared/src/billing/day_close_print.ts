import { format } from 'date-fns';

import type { Clinic } from '../models/clinic';
import { type DayClose, type DayVisit, cashForDrawer } from '../models/desk';
import { paymentMethodMeta } from '../models/invoice';
import { formatPeso } from '../models/money';
import { escapeHtml as e } from '../util/html';

/// The end-of-day summary on one sheet, to count the drawer against and
/// file. A self-contained page, like the billing statement; `printHtml`
/// opens the print dialog on it.
export function buildDayCloseHtml(args: { clinic: Clinic; day: DayClose; printedBy?: string | null; printedAt?: Date }): string {
  const { clinic, day } = args;
  const now = args.printedAt ?? new Date();
  const row = (label: string, value: string, strong = false) =>
    `<tr${strong ? ' class="strong"' : ''}><td>${e(label)}</td><td class="n">${e(value)}</td></tr>`;
  const list = (title: string, lines: string[]) =>
    lines.length === 0 ? '' : `<h2>${e(title)} (${lines.length})</h2><ul>${lines.map((l) => `<li>${e(l)}</li>`).join('')}</ul>`;
  const visit = (v: DayVisit) =>
    `${format(v.scheduledAt, 'h:mm a')} · ${v.patientName} · ${v.serviceName} · Dr. ${v.doctorName}${v.hasDraft ? ' (draft bill not issued)' : ''}`;

  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    `<title>${e(`End of day - ${clinic.name} - ${format(day.date, 'yyyy-MM-dd')}`)}</title>` +
    `<style>${css}</style></head><body>` +
    `<header><div><b>${e(clinic.name)}</b><br>End of day</div><div class="r"><b>${e(format(day.date, 'EEEE, MMMM d, y'))}</b><br>` +
    `<span class="muted">Printed ${e(format(now, 'MMM d, y · h:mm a'))}${args.printedBy?.trim() ? ` by ${e(args.printedBy.trim())}` : ''}</span></div></header>` +
    '<h2>Money received</h2><table>' +
    day.byMethod.map((m) => row(`${paymentMethodMeta[m.method].label} (${m.count})`, formatPeso(m.total))).join('') +
    row('Total collected', formatPeso(day.collected), true) +
    (day.expenses > 0 ? row('Expenses paid out', `−${formatPeso(day.expenses)}`) : '') +
    row('Cash for the drawer', formatPeso(cashForDrawer(day)), true) +
    '</table>' +
    (day.noReceiptCount > 0
      ? `<p class="muted">${day.noReceiptCount} of ${day.paymentCount} payments have no official receipt number written down.</p>`
      : '') +
    `<h2>Visits</h2><p>${day.visitCount} booked · ${day.completedCount} done · ${day.noShowCount} did not come · ${day.cancelledCount} cancelled</p>` +
    list('Visits not closed', day.openVisits.map(visit)) +
    list('Seen but not billed', day.unbilledVisits.map(visit)) +
    list(
      'Bills not fully paid',
      day.unpaidBills.map((b) => `${b.number ?? 'Bill'} · ${b.patientName} · ${formatPeso(b.balance)} of ${formatPeso(b.total)} left`),
    ) +
    list(
      'Payments voided',
      day.voidedPayments.map(
        (p) =>
          `${p.number ?? 'Bill'} · ${p.patientName} · ${formatPeso(p.amount)} ${paymentMethodMeta[p.method].label}` +
          `${p.reason == null ? '' : ` · ${p.reason}`}${p.voidedBy == null ? '' : ` · by ${p.voidedBy}`}`,
      ),
    ) +
    list('New patients', day.newPatients.map((p) => p.name)) +
    '<table class="sign"><tr><td>Cash counted</td><td>Counted by</td><td>Checked by</td></tr></table>' +
    '</body></html>'
  );
}

const css = `
@page { size: auto; margin: 14mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 11pt/1.45 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1a1a1a; background: #fff; }
header { display: flex; justify-content: space-between; gap: 16px; padding-bottom: 10px; border-bottom: 2px solid #1a1a1a; }
.r { text-align: right; }
.muted { color: #666; font-size: 9.5pt; }
h2 { font-size: 11pt; margin: 16px 0 4px; break-after: avoid; }
p { margin: 4px 0; }
ul { margin: 0; padding-left: 18px; }
li { margin: 2px 0; break-inside: avoid; }
table { width: 100%; border-collapse: collapse; }
td { padding: 4px 6px; border-bottom: 1px solid #eee; }
.n { text-align: right; font-variant-numeric: tabular-nums; }
.strong td { font-weight: 700; border-top: 1px solid #ccc; }
.sign { margin-top: 48px; break-inside: avoid; }
.sign td { width: 33%; border: 0; border-top: 1px solid #1a1a1a; font-size: 9pt; color: #666; }
.sign { border-spacing: 16px 0; border-collapse: separate; }
`;
