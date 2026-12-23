const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

/**
 * Mail delivery for transactional email (trip invoices).
 *
 * Works with any free SMTP provider:
 *   - Gmail      smtp.gmail.com:587   (use an App Password, not your login password)
 *   - Brevo      smtp-relay.brevo.com:587  (300 mails/day free)
 *   - Resend     smtp.resend.com:465  (100 mails/day free, user "resend")
 *   - Mailtrap   sandbox for testing only
 *
 * Configure with SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and
 * MAIL_FROM. When SMTP is not configured the message is written to
 * public/invoices/ instead and served for preview at /invoices/<file>, so the
 * feature still works end-to-end without any mail account.
 */

const PREVIEW_DIR = path.join(__dirname, '..', 'public', 'invoices');

let cached = null; // { key, transporter, from }

function getConfig() {
    const host = (process.env.SMTP_HOST || '').trim();
    const user = (process.env.SMTP_USER || '').trim();
    const pass = process.env.SMTP_PASS || '';
    if (!host || !user || !pass) return null;
    const port = Number(process.env.SMTP_PORT) || 587;
    return {
        host,
        port,
        secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465,
        auth: { user, pass },
        from: (process.env.MAIL_FROM || user).trim(),
    };
}

function getTransporter(cfg) {
    const key = `${cfg.host}:${cfg.port}:${cfg.user || cfg.auth.user}`;
    if (cached && cached.key === key) return cached.transporter;
    const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.auth,
        // Fail fast instead of hanging a request when the provider is down.
        connectionTimeout: 15000,
        greetingTimeout: 10000,
        socketTimeout: 20000,
    });
    cached = { key, transporter };
    return transporter;
}

/** True when real email delivery is configured. */
function isConfigured() {
    return getConfig() !== null;
}

/**
 * Sends one email. Returns { delivered: true, messageId } on success or
 * { delivered: false, previewUrl } when SMTP is not configured.
 * Throws when SMTP is configured but the provider rejects the message.
 */
async function sendMail({ to, subject, html, text }) {
    const cfg = getConfig();
    if (!cfg) {
        fs.mkdirSync(PREVIEW_DIR, { recursive: true });
        const file = `invoice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`;
        fs.writeFileSync(path.join(PREVIEW_DIR, file), html, 'utf8');
        console.log(`[mail] SMTP not configured - invoice saved to public/invoices/${file}`);
        return { delivered: false, previewUrl: `/invoices/${file}`, reason: 'SMTP is not configured' };
    }
    const info = await getTransporter(cfg).sendMail({
        from: cfg.from,
        to,
        subject,
        html,
        text,
    });
    return { delivered: true, messageId: info.messageId };
}

module.exports = { sendMail, isConfigured };
