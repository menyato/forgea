import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { tokens } from '@forgea/brand';
import {
  CLIENT_FILAMENT_WORDS,
  clientFilamentList,
  CUSTOM_REQUEST_STATUS_LABELS,
  fillQuotationText,
  formatSizeCm,
  QUOTATION_EMAIL_DEFAULTS,
  type QuotationEmailSettings,
  type QuotationLineView,
  type CustomRequestStatus,
  ORDER_STATUS_LABELS,
  type OrderStatus,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  type PrintInvoice,
} from '@forgea/types';
import type { EnvironmentVariables } from '../config/environment.js';
import type { Email } from './mailer.js';

/** Everything an email shows comes from customers or staff, so it is always escaped. */
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

interface Body {
  /** Plain paragraphs; the same text makes the plain-text and the HTML part. */
  paragraphs: string[];
  action?: { label: string; url: string };
}

/**
 * The emails the site sends, in the brand's colours and wording (ORDER_STATUS_LABELS, the
 * same words the site shows). Each has a plain-text part for mail apps that prefer it.
 */
@Injectable()
export class MailTemplates {
  private readonly site: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.site = config.get('PUBLIC_WEB_URL', { infer: true });
  }

  /** To the studio: something new needs the team (an order, a request, a lead). */
  studioAlert(o: {
    to: string;
    subject: string;
    lines: string[];
    /** Dashboard path, e.g. /admin/orders/…; a button opens it. */
    path: string;
  }): Email {
    return this.email(o.to, o.subject, {
      paragraphs: o.lines,
      action: { label: 'Open in the dashboard', url: `${this.site}${o.path}` },
    });
  }

  orderPlaced(o: {
    to: string;
    name: string;
    orderNumber: string;
    total: string;
    paymentMethod: PaymentMethod;
    depositRequired: string;
    transferPhone: string | null;
  }): Email {
    const deposit = Number(o.depositRequired) > 0;
    return this.email(o.to, `Order ${o.orderNumber} received`, {
      paragraphs: [
        `Hello ${o.name}, thank you for your order ${o.orderNumber} ($${o.total}).`,
        `Payment: ${PAYMENT_METHOD_LABELS[o.paymentMethod].toLowerCase()}.`,
        ...(deposit
          ? [
              `Made-to-order items start once the deposit of $${o.depositRequired} arrives${
                o.transferPhone
                  ? `: send it to ${o.transferPhone} with ${o.orderNumber} in the note`
                  : ''
              }.`,
            ]
          : []),
        'We will write again at every step.',
      ],
      action: { label: 'Follow your order', url: `${this.site}/orders` },
    });
  }

  orderStatus(o: {
    to: string;
    orderNumber: string;
    status: OrderStatus;
    note: string | null;
  }): Email {
    const label = ORDER_STATUS_LABELS[o.status];
    return this.email(o.to, `Order ${o.orderNumber}: ${label.title}`, {
      paragraphs: [
        `${label.title}. ${label.detail}`,
        ...(o.note ? [`A note from Forgea Lab: ${o.note}`] : []),
      ],
      action: { label: 'Follow your order', url: `${this.site}/orders` },
    });
  }

  quoteReady(r: {
    to: string;
    requestNumber: string;
    title: string;
    price: string;
    note: string | null;
    expiresAt: Date;
  }): Email {
    return this.email(r.to, `Your quote for "${r.title}"`, {
      paragraphs: [
        `Our price for "${r.title}" (${r.requestNumber}) is $${r.price}.`,
        ...(r.note ? [r.note] : []),
        `Accept it before ${r.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} to place the order.`,
      ],
      action: {
        label: 'See the quote',
        url: `${this.site}/requests/${r.requestNumber}`,
      },
    });
  }

  requestStatus(r: {
    to: string;
    requestNumber: string;
    title: string;
    status: CustomRequestStatus;
    note: string | null;
  }): Email {
    const label = CUSTOM_REQUEST_STATUS_LABELS[r.status];
    return this.email(r.to, `"${r.title}": ${label.title}`, {
      paragraphs: [
        `${label.title}. ${label.detail}`,
        ...(r.note ? [`A note from Forgea Lab: ${r.note}`] : []),
      ],
      action: {
        label: 'See the request',
        url: `${this.site}/requests/${r.requestNumber}`,
      },
    });
  }

  /**
   * The quotation itself, laid out like a document: the owner's own introduction and closing
   * (Dashboard → Payment & requests, or the standard wording), then every line with its printed
   * size, the total, and a button that opens it online, no account needed.
   */
  quotationSent(q: {
    to: string;
    name: string;
    number: string;
    total: string;
    validUntil: Date;
    lines: QuotationLineView[];
    note: string | null;
    delivery: boolean;
    token: string;
    wording: QuotationEmailSettings;
    whatsappPhone: string;
  }): Email {
    const until = q.validUntil.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const values = {
      name: q.name,
      number: q.number,
      total: `$${q.total}`,
      validUntil: until,
    };
    const words = (key: keyof QuotationEmailSettings) =>
      fillQuotationText(
        q.wording[key] ?? QUOTATION_EMAIL_DEFAULTS[key],
        values,
      );
    const paragraphs = (text: string) => text.split(/\n{2,}/);
    const url = `${this.site}/q/${encodeURIComponent(q.token)}`;
    // The colours the client sends us themselves, and how much of each.
    const toSend = clientFilamentList(q.lines);

    const text = [
      ...paragraphs(words('intro')),
      `Quotation ${q.number}, valid until ${until}`,
      ...q.lines.map(
        (l) =>
          `- ${l.description}${l.size ? `, ${formatSizeCm(l.size)}` : ''}: ${l.quantity} × $${l.unitPrice}${Number(l.discountPercent) > 0 ? ` less ${l.discountPercent}%` : ''} = $${l.lineTotal}`,
      ),
      `Total: $${q.total}${q.delivery ? ' (delivery included)' : ''}`,
      ...(toSend.length > 0
        ? [
            `${CLIENT_FILAMENT_WORDS.title}. ${CLIENT_FILAMENT_WORDS.intro}`,
            toSend.map((t) => `- ${t}`).join('\n'),
          ]
        : []),
      ...(q.note ? [q.note] : []),
      `See and accept it online: ${url}`,
      ...paragraphs(words('closing')),
      `WhatsApp: ${q.whatsappPhone}`,
      'Forgea — design and 3D printing, made in Lebanon',
    ].join('\n\n');

    const html = documentPage({
      title: 'Quotation',
      number: q.number,
      whatsappPhone: q.whatsappPhone,
      body: [
        ...paragraphs(words('intro')).map(para),
        lineTable(
          q.lines.map((l) => ({
            name: l.description,
            note: l.size
              ? `Size ${formatSizeCm(l.size)} (width × depth × height)`
              : null,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            unitNote:
              Number(l.discountPercent) > 0
                ? `less ${l.discountPercent}%`
                : null,
            total: l.lineTotal,
          })),
        ),
        totalsBox([
          {
            label: 'Total (USD, taxes included)',
            note: q.delivery ? 'delivery included' : null,
            amount: q.total,
            big: true,
          },
        ]),
        `<p style="margin:0 0 18px;font-size:13px;color:${c.textMuted}">Valid until <strong style="color:${c.text}">${escape(until)}</strong>.</p>`,
        toSend.length > 0
          ? noteBlock(
              [
                `${CLIENT_FILAMENT_WORDS.title}. ${CLIENT_FILAMENT_WORDS.intro}`,
                ...toSend.map((t) => `• ${t}`),
              ].join('\n'),
            )
          : '',
        q.note ? noteBlock(q.note) : '',
        button('See and accept the quotation', url),
        ...paragraphs(words('closing')).map(para),
      ],
    });
    return {
      to: q.to,
      subject: words('subject'),
      text,
      html,
    };
  }

  /**
   * Money received, with the invoice it went to, laid out like the quotation: what they paid
   * and how, every line, what the invoice comes to, and what is still owed (or paid in full).
   * The invoice's figures are the printed invoice's (`PrintDocuments.invoice`).
   */
  invoicePaid(o: {
    to: string;
    invoice: PrintInvoice;
    paid: { amount: string; method: 'CASH' | 'BANK'; date: string };
    whatsappPhone: string;
  }): Email {
    const i = o.invoice;
    const how = o.paid.method === 'CASH' ? 'in cash' : 'by money transfer';
    const on = new Date(`${o.paid.date}T12:00:00Z`).toLocaleDateString(
      'en-GB',
      { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' },
    );
    const settled = Number(i.balance) <= 0;
    const thanks = [
      `Dear ${i.customer.name},`,
      `Thank you: we received $${o.paid.amount} ${how} on ${on}${i.orderNumber ? ` for order ${i.orderNumber}` : ''}.`,
      settled
        ? 'Your invoice is paid in full. Here it is for your records.'
        : `Here is your invoice: $${i.balance} is still to pay.`,
    ];
    const rows: DocumentLine[] = [
      ...i.lines.map((l) => ({
        name: l.name,
        note: [...l.details, ...l.includes].join(' · ') || null,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        unitNote: null,
        total: l.total,
      })),
      ...i.charges.map((ch) => ({
        name: ch.label,
        note: null,
        quantity: null,
        unitPrice: null,
        unitNote: null,
        total: ch.amount,
      })),
    ];
    const totals: TotalRow[] = [
      ...(i.deposit
        ? [
            {
              label: `Deposit (${i.deposit.number})`,
              amount: `−${i.deposit.amount}`,
            },
          ]
        : []),
      ...(Number(i.discount) > 0
        ? [{ label: 'Discount', amount: `−${i.discount}` }]
        : []),
      { label: 'Total (USD, taxes included)', amount: i.total },
      { label: 'Paid', amount: i.paid },
      settled
        ? { label: 'Paid in full', amount: '0.00', big: true }
        : { label: 'Still to pay', amount: i.balance, big: true },
    ];
    const title = i.number ? `Invoice ${i.number}` : 'Invoice';
    const text = [
      ...thanks,
      `${title}, ${i.date}`,
      ...rows.map(
        (r) =>
          `- ${r.name}${r.quantity === null ? '' : `: ${r.quantity} × $${r.unitPrice}`} = $${r.total}`,
      ),
      ...totals.map((t) => `${t.label}: $${t.amount}`),
      `WhatsApp: ${o.whatsappPhone}`,
      'Forgea — design and 3D printing, made in Lebanon',
    ].join('\n\n');
    return {
      to: o.to,
      subject: settled
        ? `Paid in full: ${title}`
        : `Payment received: ${title}`,
      text,
      html: documentPage({
        title: 'Invoice',
        number: i.number ?? i.orderNumber ?? '',
        whatsappPhone: o.whatsappPhone,
        body: [
          ...thanks.map(para),
          lineTable(rows),
          totalsBox(totals),
          button('Follow your order', `${this.site}/orders`),
        ],
      }),
    };
  }

  /** The 6-digit code that finishes a new account (no link: it is typed into the open page). */
  emailCode(v: { to: string; code: string }): Email {
    return this.email(v.to, `${v.code} is your Forgea code`, {
      paragraphs: [
        `Your code is ${v.code}. Enter it on the page where you created your account.`,
        'It works for 10 minutes. If you did not create a Forgea account, ignore this email.',
      ],
    });
  }

  /** A quotation the customer declined (their receipt) or the studio withdrew. */
  quotationStatus(q: {
    to: string;
    name: string;
    number: string;
    status: 'DECLINED' | 'CANCELLED';
  }): Email {
    const declined = q.status === 'DECLINED';
    return this.email(
      q.to,
      declined
        ? `You declined quotation ${q.number}`
        : `Quotation ${q.number} was withdrawn`,
      {
        paragraphs: [
          `Dear ${q.name},`,
          declined
            ? `Thank you for letting us know: quotation ${q.number} is declined. If something could change your mind (the price, a size, a material), reply or message us and we will send a new one.`
            : `We have withdrawn quotation ${q.number}; it can no longer be accepted. If you still want it, ask us for a new one.`,
        ],
      },
    );
  }

  passwordReset(v: { to: string; token: string }): Email {
    return this.email(v.to, 'Choose a new password', {
      paragraphs: [
        'Someone (we hope you) asked to choose a new password for your Forgea account.',
        'The link works once, for 30 minutes. If it was not you, ignore this email: your password stays as it is.',
      ],
      action: {
        label: 'Choose a new password',
        url: `${this.site}/reset-password?token=${encodeURIComponent(v.token)}`,
      },
    });
  }

  private email(to: string, subject: string, body: Body): Email {
    const text = [
      ...body.paragraphs,
      ...(body.action ? [`${body.action.label}: ${body.action.url}`] : []),
      '',
      'Forgea — design and 3D printing, made in Lebanon',
    ].join('\n\n');
    const html = `<!doctype html><html><body style="margin:0;background:${c.background};font-family:system-ui,sans-serif;color:${c.text}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:${c.surface};border:1px solid ${c.border};border-radius:8px">
<tr><td style="padding:28px">
<p style="margin:0 0 20px;font-size:22px;font-weight:800;letter-spacing:-0.02em">Forgea</p>
${body.paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.55">${escape(p)}</p>`).join('\n')}
${
  body.action
    ? `<p style="margin:24px 0 0"><a href="${escape(body.action.url)}" style="display:inline-block;background:${c.accent};color:${c.onAccent};padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">${escape(body.action.label)}</a></p>`
    : ''
}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:${c.textMuted}">Forgea — design and 3D printing, made in Lebanon</p>
</td></tr></table></body></html>`;
    return { to, subject, text, html };
  }
}

/* The document emails (a quotation, an invoice): one layout, the brand's light colours. */

const c = tokens.color.light;
const cell = `padding:10px 8px;border-bottom:1px solid ${c.border};vertical-align:top`;
const head = `padding:8px;border-bottom:2px solid ${c.text};font-size:12px;text-transform:uppercase;letter-spacing:0.04em;color:${c.textMuted};text-align:left`;

const para = (p: string) =>
  `<p style="margin:0 0 14px;line-height:1.6">${escape(p).replace(/\n/g, '<br>')}</p>`;

const button = (label: string, url: string) =>
  `<p style="margin:8px 0 26px"><a href="${escape(url)}" style="display:inline-block;background:${c.accent};color:${c.onAccent};padding:14px 24px;border-radius:6px;text-decoration:none;font-weight:700">${escape(label)}</a></p>`;

const noteBlock = (note: string) =>
  `<div style="margin:0 0 20px;padding:14px 16px;border-left:3px solid ${c.accent};background:${c.background};line-height:1.55">${escape(note).replace(/\n/g, '<br>')}</div>`;

/** One line of a document; no quantity: a charge (delivery, rush), its amount only. */
interface DocumentLine {
  name: string;
  note: string | null;
  quantity: number | null;
  unitPrice: string | null;
  unitNote: string | null;
  total: string;
}

const small = (text: string | null, size = 13) =>
  text
    ? `<br><span style="font-size:${size}px;color:${c.textMuted}">${escape(text)}</span>`
    : '';

function lineTable(lines: DocumentLine[]): string {
  const rows = lines
    .map(
      (l) => `<tr>
<td style="${cell}"><strong>${escape(l.name)}</strong>${small(l.note)}</td>
<td style="${cell};text-align:center">${l.quantity ?? ''}</td>
<td style="${cell};text-align:right;white-space:nowrap">${l.unitPrice === null ? '' : `$${escape(l.unitPrice)}`}${small(l.unitNote, 12)}</td>
<td style="${cell};text-align:right;white-space:nowrap;font-weight:600">$${escape(l.total)}</td>
</tr>`,
    )
    .join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 8px;border-collapse:collapse;font-size:14px">
<tr><th style="${head}">Item</th><th style="${head};text-align:center">Qty</th><th style="${head};text-align:right">Unit</th><th style="${head};text-align:right">Amount</th></tr>
${rows}
</table>`;
}

interface TotalRow {
  label: string;
  note?: string | null;
  /** Already signed ("−5.00" for what is taken off). */
  amount: string;
  /** The figure that matters most: large. */
  big?: boolean;
}

function totalsBox(rows: TotalRow[]): string {
  const row = (t: TotalRow) => {
    const pad = t.big ? '12px' : '6px';
    const size = t.big
      ? 'font-size:22px;font-weight:800'
      : 'font-size:15px;font-weight:600';
    return `<tr><td style="padding:${pad} 18px;font-size:13px;color:${c.textMuted}">${escape(t.label)}${t.note ? `<br>${escape(t.note)}` : ''}</td>
<td style="padding:${pad} 18px;${size};text-align:right;white-space:nowrap">$${escape(t.amount)}</td></tr>`;
  };
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">
<tr><td></td><td align="right" style="padding:14px 8px 0">
<table role="presentation" cellpadding="0" cellspacing="0" style="background:${c.background};border-radius:8px">
${rows.map(row).join('\n')}
</table></td></tr></table>`;
}

/** The page around a document: Forgea and its name and number on top, WhatsApp below. */
function documentPage(d: {
  title: string;
  number: string;
  whatsappPhone: string;
  /** HTML blocks, already escaped. */
  body: string[];
}): string {
  return `<!doctype html><html><body style="margin:0;background:${c.background};font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:${c.text}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:${c.surface};border:1px solid ${c.border};border-radius:10px;overflow:hidden">
<tr><td style="background:${c.text};padding:22px 28px">
<table role="presentation" width="100%"><tr>
<td style="font-size:24px;font-weight:800;letter-spacing:-0.02em;color:${c.background}">Forgea</td>
<td align="right" style="font-size:13px;color:${c.background}">${escape(d.title)}<br><strong style="font-size:16px">${escape(d.number)}</strong></td>
</tr></table></td></tr>
<tr><td style="padding:28px">
${d.body.filter(Boolean).join('\n')}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid ${c.border};font-size:12px;color:${c.textMuted}">
Forgea — design and 3D printing, made in Lebanon · WhatsApp ${escape(d.whatsappPhone)}
</td></tr>
</table></td></tr></table></body></html>`;
}
