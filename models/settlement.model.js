const mongoose = require('mongoose');

/**
 * A driver payout statement for one period.
 * Amounts are in INR rupees (same unit as ride.fare) with 2 decimals.
 */
const settlementSchema = new mongoose.Schema({
    captain: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'captain',
        required: true,
        index: true
    },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    lines: [{
        ride: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride' },
        gross: { type: Number, default: 0 },
        commission: { type: Number, default: 0 },
        net: { type: Number, default: 0 },
        paymentMethod: { type: String, default: 'cash' },
        completedAt: { type: Date }
    }],
    grossTotal: { type: Number, default: 0 },
    commissionTotal: { type: Number, default: 0 },
    netTotal: { type: Number, default: 0 },
    cashCollected: { type: Number, default: 0 },
    onlineCollected: { type: Number, default: 0 },
    status: {
        type: String,
        enum: ['accrued', 'held', 'approved', 'payable', 'paid', 'failed', 'reconciled'],
        default: 'accrued'
    },
    payoutRef: { type: String, default: '' },
    payoutAt: { type: Date },
    note: { type: String, default: '' },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' }
}, { timestamps: true });

settlementSchema.index({ captain: 1, periodEnd: -1 });

const settlementModel = mongoose.model('settlement', settlementSchema);
module.exports = settlementModel;
