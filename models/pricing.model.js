const mongoose = require('mongoose');

const VEHICLES = ['moto', 'auto', 'car', 'sedan', 'xl', 'premier'];

const rateSchema = new mongoose.Schema({
    baseFare: { type: Number, min: 0 },
    bookingFee: { type: Number, min: 0 },
    distanceRate: { type: Number, min: 0 },
    timeRate: { type: Number, min: 0 },
    minimumFare: { type: Number, min: 0 },
}, { _id: false });

const rates = {};
for (const v of VEHICLES) rates[v] = rateSchema;

/**
 * Singleton pricing document ("key: default"). Rates, surge and the platform
 * commission are edited from the admin panel → Rates tab and read by the
 * fare engine on every booking. pricing.service.js merges this with the
 * built-in defaults, so a missing document means "default pricing".
 */
const pricingSchema = new mongoose.Schema({
    key: { type: String, unique: true, default: 'default' },
    rates,
    surge: { type: Number, min: 1, max: 10, default: 1 },
    commissionPercent: { type: Number, min: 0, max: 100, default: 15 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' },
}, { timestamps: true });

const pricingModel = mongoose.model('pricing', pricingSchema);
pricingModel.VEHICLES = VEHICLES;
module.exports = pricingModel;
