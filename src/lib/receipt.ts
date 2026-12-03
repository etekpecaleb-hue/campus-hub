import type { Dues } from '@/data/dues';
import { me } from '@/data/user';
import { toTrusted, zonedDate } from '@/lib/clock';
import { clockTime, naira } from '@/lib/format';
import type { DuesReceipt } from '@/store/events';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Escapes text for HTML. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** A printable dues receipt (one A4 page) for savePdf(). */
export function duesReceiptHtml({ dues, community, receipt, payer, method }: { dues: Dues; community: string; receipt: DuesReceipt; payer: string; method: string }) {
  const paid = zonedDate(toTrusted(receipt.paidAt));
  const date = `${paid.getDate()} ${MONTHS[paid.getMonth()]} ${paid.getFullYear()}`;
  const itemsTotal = dues.items.reduce((n, i) => n + i.amount, 0);
  const fee = receipt.total - itemsTotal;
  const rows = [...dues.items.map((i) => [i.label, naira(i.amount)]), ...(fee > 0 ? [['Service fee', naira(fee)]] : [])]
    .map(([label, amount]) => `<tr><td>${esc(label)}</td><td>${esc(amount)}</td></tr>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${esc(receipt.receipt)}</title><style>
body{font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0D0C1D;margin:40px}
.top{display:flex;justify-content:space-between;align-items:baseline;border-bottom:3px solid #067C35;padding-bottom:12px}
h1{font-size:26px;margin:0}.muted{color:#6B6880}p{line-height:1.5}
table{width:100%;border-collapse:collapse;margin-top:24px}td{padding:10px 0;border-bottom:1px solid #EEE}td:last-child{text-align:right}
.total td{font-weight:700;font-size:18px;border-bottom:none}
.paid{display:inline-block;background:#E7F8EE;color:#17804A;padding:6px 14px;border-radius:99px;font-weight:700;letter-spacing:1px;margin-top:16px}
footer{margin-top:40px;font-size:12px}
</style></head><body>
<div class="top"><h1>Campus Hub</h1><span class="muted">Receipt ${esc(receipt.receipt)}</span></div>
<p><strong>${esc(dues.title)}</strong><br><span class="muted">${esc(community)} · ${esc(dues.session)}</span></p>
<p>Paid by <strong>${esc(payer)}</strong> · ${esc(me.department)}, ${esc(me.level)}<br><span class="muted">${esc(date)} at ${esc(clockTime(receipt.paidAt))} · ${esc(method)}</span></p>
<table>${rows}<tr class="total"><td>Total paid</td><td>${esc(naira(receipt.total))}</td></tr></table>
<span class="paid">PAID</span>
<footer class="muted">Campus Hub by CaChi Cloud (C3). The association’s executives saw this payment the moment it went through. Keep this receipt for your records.</footer>
</body></html>`;
}
