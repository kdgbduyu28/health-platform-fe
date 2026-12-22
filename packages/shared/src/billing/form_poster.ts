import type { Clinic } from '../models/clinic';
import { escapeHtml as e } from '../util/html';
import { qrPath } from '../util/qr';

/// The poster for the front desk or the waiting room: scan this, fill in the
/// form on your own phone. One page, on A4 or anything near it. The address
/// is printed too, for whoever cannot scan.
export function buildFormPosterHtml(args: { clinic: Clinic; url: string; logoSrc?: (url: string) => string | null }): string {
  const { clinic, url } = args;
  const logo = clinic.logoUrl == null || clinic.logoUrl.trim() === '' ? null : (args.logoSrc ?? ((u) => u))(clinic.logoUrl);
  const qr = qrPath(url);
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    `<title>${e(`Patient form - ${clinic.name}`)}</title>` +
    `<style>${css}</style></head><body>` +
    (logo == null ? '' : `<img class="logo" src="${e(logo)}" alt="">`) +
    `<div class="clinic">${e(clinic.name)}</div>` +
    '<h1>New here? Fill in your form on your phone.</h1>' +
    `<svg class="qr" viewBox="0 0 ${qr.size} ${qr.size}" shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect width="${qr.size}" height="${qr.size}" fill="#fff"/><path d="${qr.path}" fill="#000"/></svg>` +
    '<ol><li>Point your phone camera at the code and open the link.</li>' +
    '<li>Answer the questions about you and your health.</li>' +
    '<li>Tell the front desk when you have sent it.</li></ol>' +
    `<p class="url">${e(url.replace(/^https?:\/\//, ''))}</p>` +
    '<p class="small">No app or account needed. Only the clinic sees your answers. You may also ask for help at the front desk.</p>' +
    '</body></html>'
  );
}

const css = `
@page { size: A4; margin: 16mm; }
* { box-sizing: border-box; }
body { margin: 0; text-align: center; font: 15pt/1.5 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #111; background: #fff; }
.logo { max-height: 24mm; max-width: 70mm; }
.clinic { font-size: 18pt; font-weight: 600; margin-top: 4mm; }
h1 { font-size: 28pt; line-height: 1.2; margin: 8mm auto 6mm; max-width: 160mm; }
.qr { width: 95mm; height: 95mm; }
ol { display: inline-block; text-align: left; margin: 4mm 0; padding-left: 8mm; }
.url { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11pt; word-break: break-all; margin: 2mm 0; }
.small { font-size: 11pt; color: #555; }
`;
