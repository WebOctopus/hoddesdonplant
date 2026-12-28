// The branded layout for every email the website sends: the enquiry to the
// business and the confirmation to the customer.
//
// Email programs ignore most modern CSS, so this is a table layout with the
// styles written on each tag. Colours match src/styles/tokens.css. The logo is
// loaded from the website itself (public/brand), so it needs the address the
// site is running on: the netlify.app address today, the real domain after the
// switch.

import { site } from '../config/site';
import type { SiteDetails } from './site-details';

const COLOUR = {
  brand: '#084397',
  dark: '#05285c',
  accent: '#ff6b00',
  accentInk: '#0c1b2a',
  tint: '#eef3fa',
  ink: '#16202b',
  muted: '#55606c',
  footerText: '#d5e0f0',
  footerLink: '#ffb37a',
};

const FONT = 'Arial, Helvetica, sans-serif';

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface EmailLayout {
  /** The phone number and address for the foot of the email. */
  business: SiteDetails;
  /** The address the site is running on, for example https://hoddesdonplant.co.uk */
  origin: string;
  /** Shown as the preview line in the inbox, after the subject. */
  preheader: string;
  heading: string;
  greeting?: string;
  paragraphs?: string[];
  /** Label and value pairs, shown in a shaded box. */
  rows?: [string, string][];
  /** A longer piece of text with a label above it, such as the customer's message. */
  note?: { label: string; text: string };
  paragraphsAfter?: string[];
  button?: { label: string; href: string };
  /** A plain link under the button, such as "Open it in the editor". */
  link?: { label: string; href: string };
  signOff?: string[];
  /** Small grey text under the email. */
  smallPrint: string;
}

const para = (text: string, extra = '') =>
  `<p style="margin: 0 0 16px; font-family: ${FONT}; font-size: 16px; line-height: 1.6; color: ${COLOUR.ink};${extra}">${escapeHtml(text)}</p>`;

export function renderEmail(layout: EmailLayout): string {
  const origin = layout.origin.replace(/\/+$/, '');
  const host = new URL(origin).host;
  const since = site.establishedYear ? `Digger, dumper and tool hire since ${site.establishedYear}` : 'Digger, dumper and tool hire';

  const rows = layout.rows?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOUR.tint}" style="background: ${COLOUR.tint}; border-radius: 6px; margin: 8px 0 24px;">` +
      `<tr><td style="padding: 12px 20px;">` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
      layout.rows
        .map(
          ([label, value]) =>
            `<tr>` +
            `<td valign="top" style="padding: 8px 16px 8px 0; width: 130px; font-family: ${FONT}; font-size: 14px; line-height: 1.5; color: ${COLOUR.muted};">${escapeHtml(label)}</td>` +
            `<td valign="top" style="padding: 8px 0; font-family: ${FONT}; font-size: 15px; line-height: 1.5; font-weight: bold; color: ${COLOUR.ink};">${escapeHtml(value)}</td>` +
            `</tr>`,
        )
        .join('') +
      `</table></td></tr></table>`
    : '';

  const note = layout.note
    ? `<p style="margin: 0 0 6px; font-family: ${FONT}; font-size: 14px; line-height: 1.5; color: ${COLOUR.muted};">${escapeHtml(layout.note.label)}</p>` +
      para(layout.note.text, ' white-space: pre-wrap; margin-bottom: 24px;')
    : '';

  const button = layout.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 8px 0 24px;"><tr>` +
      `<td bgcolor="${COLOUR.accent}" style="background: ${COLOUR.accent}; border-radius: 6px;">` +
      `<a href="${escapeHtml(layout.button.href)}" style="display: inline-block; padding: 13px 24px; font-family: ${FONT}; font-size: 16px; font-weight: bold; line-height: 1.2; color: ${COLOUR.accentInk}; text-decoration: none; border-radius: 6px;">${escapeHtml(layout.button.label)}</a>` +
      `</td></tr></table>`
    : '';

  const link = layout.link
    ? `<p style="margin: 0 0 24px; font-family: ${FONT}; font-size: 15px; line-height: 1.6;">` +
      `<a href="${escapeHtml(layout.link.href)}" style="color: ${COLOUR.brand}; font-weight: bold;">${escapeHtml(layout.link.label)}</a></p>`
    : '';

  const signOff = layout.signOff?.length
    ? `<p style="margin: 0; font-family: ${FONT}; font-size: 16px; line-height: 1.6; color: ${COLOUR.ink};">${layout.signOff.map(escapeHtml).join('<br>')}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(layout.heading)}</title>
<style>
  @media (max-width: 620px) {
    .pad { padding-left: 20px !important; padding-right: 20px !important; }
  }
</style>
</head>
<body style="margin: 0; padding: 0; background: ${COLOUR.tint};">
<div style="display: none; max-height: 0; overflow: hidden; opacity: 0; color: transparent;">${escapeHtml(layout.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOUR.tint}" style="background: ${COLOUR.tint};">
<tr><td align="center" style="padding: 24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width: 100%; max-width: 600px; background: #ffffff; border-radius: 8px; overflow: hidden;">
<tr><td class="pad" bgcolor="${COLOUR.brand}" style="background: ${COLOUR.brand}; padding: 24px 32px;">
<a href="${escapeHtml(origin)}/" style="text-decoration: none;"><img src="${escapeHtml(origin)}/brand/logo-digger-white.png" width="240" height="60" alt="${escapeHtml(site.name)}" style="display: block; border: 0; width: 240px; height: auto; font-family: ${FONT}; font-size: 20px; font-weight: bold; color: #ffffff;"></a>
</td></tr>
<tr><td height="4" bgcolor="${COLOUR.accent}" style="background: ${COLOUR.accent}; height: 4px; line-height: 4px; font-size: 0;">&nbsp;</td></tr>
<tr><td class="pad" style="padding: 32px;">
<h1 style="margin: 0 0 20px; font-family: ${FONT}; font-size: 24px; line-height: 1.3; color: ${COLOUR.accentInk};">${escapeHtml(layout.heading)}</h1>
${layout.greeting ? para(layout.greeting) : ''}
${(layout.paragraphs ?? []).map((p) => para(p)).join('\n')}
${rows}
${note}
${(layout.paragraphsAfter ?? []).map((p) => para(p)).join('\n')}
${button}
${link}
${signOff}
</td></tr>
<tr><td class="pad" bgcolor="${COLOUR.dark}" style="background: ${COLOUR.dark}; padding: 24px 32px; font-family: ${FONT}; font-size: 13px; line-height: 1.7; color: ${COLOUR.footerText};">
<strong style="color: #ffffff; font-size: 14px;">${escapeHtml(site.name)}</strong><br>
${escapeHtml(since)}<br>
${escapeHtml(layout.business.fullAddress)}<br>
<a href="tel:${escapeHtml(layout.business.contact.phoneHref)}" style="color: ${COLOUR.footerLink}; text-decoration: none;">${escapeHtml(layout.business.contact.phoneDisplay)}</a>
&nbsp;&middot;&nbsp;
<a href="${escapeHtml(origin)}/" style="color: ${COLOUR.footerLink}; text-decoration: none;">${escapeHtml(host)}</a>
</td></tr>
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 600px;">
<tr><td style="padding: 16px 20px 0; font-family: ${FONT}; font-size: 12px; line-height: 1.5; color: ${COLOUR.muted}; text-align: center;">${escapeHtml(layout.smallPrint)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** The plain-text version that goes alongside the HTML. */
export function renderText(
  layout: Omit<EmailLayout, 'origin' | 'preheader' | 'button'> & { origin: string; extraLines?: string[] },
): string {
  const host = new URL(layout.origin).host;
  return [
    layout.heading,
    '',
    ...(layout.greeting ? [layout.greeting, ''] : []),
    ...(layout.paragraphs ?? []).flatMap((p) => [p, '']),
    ...(layout.rows?.length ? [...layout.rows.map(([label, value]) => `${label}: ${value}`), ''] : []),
    ...(layout.note ? [`${layout.note.label}:`, layout.note.text, ''] : []),
    ...(layout.paragraphsAfter ?? []).flatMap((p) => [p, '']),
    ...(layout.link ? [`${layout.link.label}: ${layout.link.href}`, ''] : []),
    ...(layout.extraLines ?? []),
    ...(layout.signOff?.length ? [...layout.signOff, ''] : []),
    '--',
    site.name,
    layout.business.fullAddress,
    `${layout.business.contact.phoneDisplay} | ${host}`,
    '',
    layout.smallPrint,
  ].join('\n');
}
