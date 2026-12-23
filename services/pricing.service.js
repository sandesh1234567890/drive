const pricingModel = require('../models/pricing.model');
const pricingAuditModel = require('../models/pricing_audit.model');

/**
 * Single source of truth for rider fares and the driver commission.
 *
 * Stored in MongoDB (one "default" document) and edited from the admin
 * panel. Every reader goes through getPricing(), which caches for 30 s and
 * falls back to the defaults below when the database is unreachable - so a
 * booking never fails because pricing could not be loaded.
 */

const VEHICLES = ['moto', 'auto', 'car', 'sedan', 'xl', 'premier'];

const DEFAULTS = {
    rates: {
        moto:    { baseFare: 20, bookingFee: 1.5, distanceRate: 8,  timeRate: 1.5, minimumFare: 25 },
        auto:    { baseFare: 30, bookingFee: 1.5, distanceRate: 10, timeRate: 2.0, minimumFare: 32 },
        car:     { baseFare: 50, bookingFee: 2.0, distanceRate: 14, timeRate: 3.0, minimumFare: 55 },
        sedan:   { baseFare: 65, bookingFee: 2.0, distanceRate: 17, timeRate: 3.5, minimumFare: 70 },
        xl:      { baseFare: 90, bookingFee: 2.5, distanceRate: 24, timeRate: 4.5, minimumFare: 95 },
        premier: { baseFare: 75, bookingFee: 2.0, distanceRate: 22, timeRate: 4.0, minimumFare: 80 },
    },
    surge: 1,
    // Keeps existing deployments on their env value until an admin saves a rate.
    commissionPercent: Math.min(100, Math.max(0, Number(process.env.COMMISSION_PERCENT ?? 15))),
};

const RATE_FIELDS = Object.keys(DEFAULTS.rates.car);
const CACHE_TTL_MS = 30 * 1000;

let cache = { at: 0, value: null };

const clone = (value) => JSON.parse(JSON.stringify(value));

function clampNumber(value, fallback, { min = 0, max = 100000 } = {}) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
}

function mergePricing(doc) {
    const out = clone(DEFAULTS);
    if (!doc) return out;
    if (doc.surge != null) out.surge = clampNumber(doc.surge, out.surge, { min: 1, max: 10 });
    if (doc.commissionPercent != null) out.commissionPercent = clampNumber(doc.commissionPercent, out.commissionPercent, { min: 0, max: 100 });
    for (const v of VEHICLES) {
        const r = doc.rates && doc.rates[v];
        if (!r) continue;
        for (const k of RATE_FIELDS) {
            if (r[k] != null) out.rates[v][k] = clampNumber(r[k], out.rates[v][k]);
        }
    }
    return out;
}

/** Current pricing { rates, surge, commissionPercent } (cached 30 s). */
async function getPricing({ fresh = false } = {}) {
    if (!fresh && cache.value && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
    let doc = null;
    try {
        doc = await pricingModel.findOne({ key: 'default' }).lean();
    } catch (err) {
        console.error('[pricing] load failed, using defaults -', err.message);
    }
    cache = { at: Date.now(), value: mergePricing(doc) };
    return cache.value;
}

/** Writes one audit entry - never blocks a rate change if the log fails. */
async function recordAudit({ action, before, after, admin }) {
    try {
        await pricingAuditModel.create({
            admin: admin && admin._id ? admin._id : undefined,
            adminEmail: (admin && admin.email) || '',
            action,
            before,
            after,
        });
    } catch (err) {
        console.error('[pricing] audit write failed -', err.message);
    }
}

/** Applies a partial update ({ rates?, surge?, commissionPercent? }) and saves it. */
async function updatePricing(patch = {}, admin) {
    const current = await getPricing({ fresh: true });
    const next = clone(current);

    if (patch.surge != null) next.surge = clampNumber(patch.surge, current.surge, { min: 1, max: 10 });
    if (patch.commissionPercent != null) next.commissionPercent = clampNumber(patch.commissionPercent, current.commissionPercent, { min: 0, max: 100 });

    if (patch.rates && typeof patch.rates === 'object') {
        for (const v of VEHICLES) {
            const r = patch.rates[v];
            if (!r || typeof r !== 'object') continue;
            for (const k of RATE_FIELDS) {
                if (r[k] != null) next.rates[v][k] = clampNumber(r[k], current.rates[v][k]);
            }
        }
    }

    const doc = await pricingModel.findOneAndUpdate(
        { key: 'default' },
        {
            $set: {
                rates: next.rates,
                surge: next.surge,
                commissionPercent: next.commissionPercent,
                updatedBy: admin && admin._id ? admin._id : undefined,
            },
        },
        { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    cache = { at: Date.now(), value: mergePricing(doc) };
    await recordAudit({ action: 'update', before: current, after: cache.value, admin });
    return cache.value;
}

/** Deletes the override document - built-in defaults become active again. */
async function resetPricing(admin) {
    const current = await getPricing({ fresh: true });
    await pricingModel.deleteOne({ key: 'default' });
    cache = { at: 0, value: null };
    const next = await getPricing({ fresh: true });
    await recordAudit({ action: 'reset', before: current, after: next, admin });
    return next;
}

/** Most recent rate changes first (for the admin panel). */
async function listAudit(limit = 20) {
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    return pricingAuditModel
        .find({})
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .lean();
}

module.exports = { getPricing, updatePricing, resetPricing, listAudit, VEHICLES, RATE_FIELDS, DEFAULTS };
