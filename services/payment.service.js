const crypto = require('crypto');

/**
 * Razorpay integration (India) via the REST API.
 * Activates when RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set.
 * Docs: https://razorpay.com/docs/api/orders/
 */

function isConfigured() {
    return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

function authHeader() {
    const pair = `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`;
    return `Basic ${Buffer.from(pair).toString('base64')}`;
}

/**
 * Create a Razorpay order for an amount in paise.
 * Returns { id, amount, currency, receipt }.
 */
async function createOrder({ amountPaise, receipt }) {
    if (!isConfigured()) {
        const error = new Error('Online payments are not configured yet');
        error.code = 'GATEWAY_NOT_CONFIGURED';
        throw error;
    }
    if (!Number.isInteger(amountPaise) || amountPaise < 100) {
        throw new Error('Amount must be at least 100 paise');
    }

    const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: authHeader(),
        },
        body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt: receipt || undefined,
            payment_capture: 1,
        }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(data?.error?.description || `Payment provider error (${response.status})`);
        error.code = 'GATEWAY_ERROR';
        throw error;
    }
    return data;
}

/**
 * Verify a checkout signature: HMAC_SHA256(order_id + "|" + payment_id, secret)
 * must equal the signature returned by the checkout. Never trust the client
 * alone for this.
 */
function verifySignature({ orderId, paymentId, signature }) {
    if (!isConfigured()) return false;
    if (!orderId || !paymentId || !signature) return false;
    const expected = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
    try {
        return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(signature)));
    } catch (_) {
        return false;
    }
}

module.exports = { isConfigured, createOrder, verifySignature };
