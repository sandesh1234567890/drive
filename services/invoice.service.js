/**
 * Trip invoice rendering for VIO City rides.
 *
 * One ride produces one deterministic invoice - no stored copy is needed,
 * the invoice number is derived from the ride id and trip date:
 *   VIO-YYYYMMDD-XXXXXX   (XXXXXX = last 6 chars of the ride id)
 */

const APP_NAME = 'VIO City';
const SUPPORT_EMAIL = 'support@viocity.app';
const PLATFORM_COMMISSION_RATE = 0.15;

const pad = (n) => String(n).padStart(2, '0');

function invoiceNumberFor(ride) {
    const d = new Date(ride.createdAt || Date.now());
    const date = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    return `VIO-${date}-${String(ride._id).slice(-6).toUpperCase()}`;
}

function formatInr(value) {
    const n = Number(value) || 0;
    return `\u20B9${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatIst(value) {
    if (!value) return '-';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '-';
    return `${d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })} IST`;
}

function fullName(person) {
    if (!person || !person.fullname) return '';

    const f = person.fullname;
    return [f.firstname, f.lastname].filter(Boolean).join(' ').trim();
}

function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function durationLabel(seconds) {
    const s = Number(seconds) || 0;
    if (s <= 0) return '-';
    const m = Math.round(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

function distanceLabel(meters) {
    const m = Number(meters) || 0;
    if (m <= 0) return '-';
    return `${(m / 1000).toFixed(1)} km`;
}

/**
 * Builds the invoice for one ride.
 * @param {object} ride populated ride: user (fullname, email), captain (fullname, email, vehicle)
 * @param {{ forCaptain?: boolean }} opts captain version bills the driver and shows earnings
 * @returns {{ subject: string, html: string, text: string, invoiceNumber: string }}
 */
function buildRideInvoice(ride, { forCaptain = false } = {}) {
    const invoiceNumber = invoiceNumberFor(ride);
    const fare = Number(ride.fare) || 0;
    const tip = Number(ride.tip) || 0;
    const cancellationFee = Number(ride.cancellationFee) || 0;
    const total = fare + tip + cancellationFee;

    const riderName = fullName(ride.user) || 'Rider';
    const captainName = fullName(ride.captain) || 'Captain';
    const captainVehicle = ride.captain && ride.captain.vehicle
        ? `${ride.captain.vehicle.color || ''} ${ride.captain.vehicle.plate || ''}`.trim()
        : '';
    const vehicleType = (ride.captain && ride.captain.vehicle && ride.captain.vehicle.vehicleType) || ride.vehicle || 'car';

    const commission = Number(ride.commissionAmount) ||
        Math.round(fare * PLATFORM_COMMISSION_RATE);
    const driverNet = Number(ride.driverNetAmount) || Math.max(fare - commission, 0);

    const recipient = forCaptain ? ride.captain : ride.user;
    const recipientName = forCaptain ? captainName : riderName;
    const recipientEmail = (recipient && recipient.email) || '';

    const paymentMethod = String(ride.paymentMethod || 'cash').toUpperCase();
    const paymentStatus = String(ride.paymentStatus || 'unpaid');
    const paidLabel = paymentStatus === 'paid'
        ? `Paid online${ride.paidAt ? ` on ${formatIst(ride.paidAt)}` : ''}`
        : paymentStatus === 'pending'
            ? 'Online payment pending verification'
            : paymentStatus === 'refunded'
                ? 'Refunded'
                : paymentMethod === 'CASH' ? 'Cash - collected by captain' : 'Unpaid';

    const tripDate = formatIst(ride.createdAt);
    const statusLabel = String(ride.status || '').replace(/^\w/, (c) => c.toUpperCase());

    const rows = [];
    rows.push(['Trip fare', formatInr(fare)]);
    if (cancellationFee > 0) rows.push(['Cancellation fee', formatInr(cancellationFee)]);
    if (tip > 0) rows.push(['Tip', formatInr(tip)]);

    const chargeRows = rows
        .map(([label, value]) => `
            <tr>
              <td style="padding:7px 0;color:#374151;font-size:13px;">${esc(label)}</td>
              <td align="right" style="padding:7px 0;color:#111827;font-size:13px;">${esc(value)}</td>
            </tr>`)
        .join('');

    const earningsBlock = forCaptain ? `
        <tr><td colspan="2" style="padding-top:14px;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;">
            <tr><td style="padding:12px 14px;">
              <div style="font-size:11px;letter-spacing:1px;color:#166534;font-weight:700;text-transform:uppercase;">Your earnings</div>
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin-top:6px;">
                <tr>
                  <td style="font-size:13px;color:#166534;padding:3px 0;">Platform commission</td>
                  <td align="right" style="font-size:13px;color:#166534;padding:3px 0;">-${esc(formatInr(commission))}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#166534;font-weight:700;padding:3px 0;">Net earnings</td>
                  <td align="right" style="font-size:14px;color:#166534;font-weight:700;padding:3px 0;">${esc(formatInr(driverNet))}</td>
                </tr>
              </table>
            </td></tr>
          </table>
        </td></tr>` : '';

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(APP_NAME)} invoice ${esc(invoiceNumber)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f3f4f6;padding:24px 12px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" role="presentation" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
        <!-- header -->
        <tr><td style="background:#0b0f14;padding:22px 28px;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
            <tr>
              <td style="color:#ffffff;font-size:20px;font-weight:800;letter-spacing:2px;">${APP_NAME.toUpperCase()}</td>
              <td align="right" style="color:#9ca3af;font-size:11px;letter-spacing:1px;text-transform:uppercase;">${forCaptain ? 'Driver invoice' : 'Trip invoice'}</td>
            </tr>
          </table>
        </td></tr>
        <!-- meta -->
        <tr><td style="padding:26px 28px 6px;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
            <tr>
              <td style="vertical-align:top;">
                <div style="font-size:11px;letter-spacing:1px;color:#6b7280;text-transform:uppercase;">Billed to</div>
                <div style="font-size:15px;color:#111827;font-weight:700;margin-top:4px;">${esc(recipientName)}</div>
                ${recipientEmail ? `<div style="font-size:12px;color:#6b7280;">${esc(recipientEmail)}</div>` : ''}
              </td>
              <td align="right" style="vertical-align:top;">
                <div style="font-size:11px;letter-spacing:1px;color:#6b7280;text-transform:uppercase;">Invoice</div>
                <div style="font-size:13px;color:#111827;font-weight:700;margin-top:4px;">${esc(invoiceNumber)}</div>
                <div style="font-size:12px;color:#6b7280;">${esc(tripDate)}</div>
              </td>
            </tr>
          </table>
        </td></tr>
        <!-- trip -->
        <tr><td style="padding:18px 28px 0;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border:1px solid #e5e7eb;border-radius:8px;">
            <tr><td style="padding:14px 16px;">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                <tr><td style="font-size:11px;letter-spacing:1px;color:#6b7280;text-transform:uppercase;padding-bottom:8px;" colspan="2">Trip details</td></tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;width:120px;">Status</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;">${esc(statusLabel)}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;">Pickup</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;">${esc(ride.pickup || '-')}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;">Drop</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;">${esc(ride.destination || '-')}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;">Captain</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;">${esc(captainName)}${captainVehicle ? ` &middot; ${esc(captainVehicle)}` : ''}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;">Rider</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;">${esc(riderName)}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;">Vehicle</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;text-transform:capitalize;">${esc(vehicleType)}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;">Distance</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;">${esc(distanceLabel(ride.distance))}</td>
                </tr>
                <tr>
                  <td style="font-size:13px;color:#374151;padding:3px 0;">Duration</td>
                  <td style="font-size:13px;color:#111827;padding:3px 0;">${esc(durationLabel(ride.duration))}</td>
                </tr>
              </table>
            </td></tr>
          </table>
        </td></tr>
        <!-- charges -->
        <tr><td style="padding:18px 28px 0;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
            <tr>
              <td style="font-size:11px;letter-spacing:1px;color:#6b7280;text-transform:uppercase;padding-bottom:6px;">Charges</td>
              <td align="right" style="font-size:11px;letter-spacing:1px;color:#6b7280;text-transform:uppercase;padding-bottom:6px;">Amount</td>
            </tr>
            ${chargeRows}
            <tr><td colspan="2" style="border-top:1px solid #e5e7eb;padding-top:10px;"></td></tr>
            <tr>
              <td style="font-size:15px;color:#111827;font-weight:800;padding:4px 0;">Total</td>
              <td align="right" style="font-size:17px;color:#111827;font-weight:800;padding:4px 0;">${esc(formatInr(total))}</td>
            </tr>
            <tr>
              <td colspan="2" style="font-size:12px;color:#6b7280;padding-top:4px;">${esc(paymentMethod)} &middot; ${esc(paidLabel)}</td>
            </tr>
            ${earningsBlock}
          </table>
        </td></tr>
        <!-- footer -->
        <tr><td style="padding:24px 28px 28px;">
          <div style="border-top:1px solid #e5e7eb;padding-top:14px;font-size:11px;color:#9ca3af;line-height:1.6;">
            This is a computer-generated invoice and needs no signature.<br/>
            Questions? Write to ${SUPPORT_EMAIL} and quote ${esc(invoiceNumber)}.<br/>
            ${APP_NAME} &middot; Made with care in India.
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    const text = [
        `${APP_NAME.toUpperCase()} - ${forCaptain ? 'DRIVER INVOICE' : 'TRIP INVOICE'}`,
        `Invoice: ${invoiceNumber}`,
        `Date: ${tripDate}`,
        `Billed to: ${recipientName}${recipientEmail ? ` <${recipientEmail}>` : ''}`,
        '',
        `Status: ${statusLabel}`,
        `Pickup: ${ride.pickup || '-'}`,
        `Drop: ${ride.destination || '-'}`,
        `Captain: ${captainName}${captainVehicle ? ` (${captainVehicle})` : ''}`,
        `Distance: ${distanceLabel(ride.distance)}  Duration: ${durationLabel(ride.duration)}`,
        '',
        `Trip fare: ${formatInr(fare)}`,
        ...(cancellationFee > 0 ? [`Cancellation fee: ${formatInr(cancellationFee)}`] : []),
        ...(tip > 0 ? [`Tip: ${formatInr(tip)}`] : []),
        `TOTAL: ${formatInr(total)}`,
        `Payment: ${paymentMethod} - ${paidLabel}`,
        ...(forCaptain ? [
            '',
            `Platform commission: -${formatInr(commission)}`,
            `Net earnings: ${formatInr(driverNet)}`,
        ] : []),
        '',
        `Computer-generated invoice. Questions: ${SUPPORT_EMAIL} (quote ${invoiceNumber}).`,
    ].join('\n');

    const subject = `${APP_NAME} ${forCaptain ? 'driver' : 'trip'} invoice ${invoiceNumber}`;

    return { subject, html, text, invoiceNumber };
}

module.exports = { buildRideInvoice, invoiceNumberFor };
