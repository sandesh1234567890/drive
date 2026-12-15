const bcrypt = require('bcrypt');
const crypto = require('crypto');
const otpModel = require('../models/otp.model');

const OTP_TTL_MS = 5 * 60 * 1000;      // code valid for 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000;  // one request per minute per phone
const MAX_REQUESTS_PER_HOUR = 5;
const MAX_VERIFY_ATTEMPTS = 5;

/**
 * Normalise an Indian mobile number to +91XXXXXXXXXX.
 * Accepts "9876543210", "09876543210", "+91 98765 43210", "919876543210".
 * Returns null when the number is not a valid 10-digit Indian mobile.
 */
function normalizePhone(raw) {
    if (raw === null || raw === undefined) return null;
    let digits = String(raw).replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length !== 10 || !/^[6-9]\d{9}$/.test(digits)) return null;
    return `+91${digits}`;
}

/** "98765 43210" style display for logs/UI. */
function maskPhone(phone) {
    return phone ? `${phone.slice(0, 3)}******${phone.slice(-2)}` : '';
}

/**
 * Send the OTP through an SMS provider when one is configured.
 * Supported env: SMS_PROVIDER_URL, SMS_PROVIDER_KEY, SMS_SENDER_ID, SMS_TEMPLATE.
 * Without a provider the code is only logged (dev) and returned by the caller
 * outside production, so the app stays usable in demos.
 */
async function sendSms(phone, code) {
    const url = process.env.SMS_PROVIDER_URL;
    if (!url) {
        console.log(`[otp] dev mode: OTP for ${maskPhone(phone)} is ${code}`);
        return { sent: false, reason: 'no-provider' };
    }
    try {
        const body = JSON.stringify({
            to: phone,
            message: `Your VIO CITY code is ${code}. Valid 5 minutes. Do not share it.`,
            sender: process.env.SMS_SENDER_ID || '',
            template: process.env.SMS_TEMPLATE || ''
        });
        // Node 18+ has global fetch.
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(process.env.SMS_PROVIDER_KEY ? { Authorization: `Bearer ${process.env.SMS_PROVIDER_KEY}` } : {})
            },
            body
        });
        if (!res.ok) {
            console.error(`[otp] SMS provider returned ${res.status}`);
            return { sent: false, reason: `provider-${res.status}` };
        }
        return { sent: true };
    } catch (error) {
        console.error(`[otp] SMS send failed: ${error.message}`);
        return { sent: false, reason: 'send-failed' };
    }
}

/**
 * Create and send an OTP. Returns { ok, retryAfterMs?, devOtp? }.
 * devOtp is only included outside production and when no provider is set.
 */
async function requestOtp(rawPhone) {
    const phone = normalizePhone(rawPhone);
    if (!phone) return { ok: false, status: 400, message: 'Enter a valid 10-digit Indian mobile number' };

    const latest = await otpModel.findOne({ phone }).sort({ createdAt: -1 });
    if (latest && !latest.consumed) {
        const age = Date.now() - new Date(latest.createdAt).getTime();
        if (age < RESEND_COOLDOWN_MS) {
            const wait = Math.ceil((RESEND_COOLDOWN_MS - age) / 1000);
            return { ok: false, status: 429, message: `Please wait ${wait}s before requesting another code`, retryAfterMs: RESEND_COOLDOWN_MS - age };
        }
    }
    const lastHour = await otpModel.countDocuments({
        phone,
        createdAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) }
    });
    if (lastHour >= MAX_REQUESTS_PER_HOUR) {
        return { ok: false, status: 429, message: 'Too many codes requested. Try again in an hour.' };
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const otpHash = await bcrypt.hash(code, 10);
    await otpModel.create({ phone, otpHash, expiresAt: new Date(Date.now() + OTP_TTL_MS) });

    const delivery = await sendSms(phone, code);
    const devMode = process.env.NODE_ENV !== 'production' && !delivery.sent;
    return {
        ok: true,
        phone,
        sent: delivery.sent,
        ...(devMode ? { devOtp: code } : {}),
        message: delivery.sent
            ? `Code sent to ${maskPhone(phone)}`
            : 'SMS provider not configured - code shown in app (development mode)'
    };
}

/**
 * Verify an OTP for a phone. On success the row is consumed.
 * Returns { ok, phone } or { ok:false, status, message }.
 */
async function verifyOtp(rawPhone, rawCode) {
    const phone = normalizePhone(rawPhone);
    if (!phone) return { ok: false, status: 400, message: 'Enter a valid 10-digit Indian mobile number' };
    const code = String(rawCode || '').trim();
    if (!/^\d{6}$/.test(code)) return { ok: false, status: 400, message: 'Enter the 6-digit code' };

    const row = await otpModel.findOne({ phone, consumed: false }).sort({ createdAt: -1 });
    if (!row) return { ok: false, status: 400, message: 'Request a new code' };
    if (row.expiresAt.getTime() < Date.now()) {
        return { ok: false, status: 400, message: 'Code expired. Request a new one.' };
    }
    if (row.attempts >= MAX_VERIFY_ATTEMPTS) {
        return { ok: false, status: 429, message: 'Too many attempts. Request a new code.' };
    }

    const matches = await bcrypt.compare(code, row.otpHash);
    if (!matches) {
        row.attempts += 1;
        await row.save();
        return { ok: false, status: 401, message: 'Incorrect code', attemptsLeft: MAX_VERIFY_ATTEMPTS - row.attempts };
    }

    row.consumed = true;
    await row.save();
    return { ok: true, phone };
}

module.exports = { normalizePhone, maskPhone, requestOtp, verifyOtp, OTP_TTL_MS };
