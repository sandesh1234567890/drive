const mongoose = require('mongoose');

/**
 * Append-only log of fare / commission changes made from the admin panel.
 * One entry per save or reset, with the admin, the full before/after pricing
 * snapshot and the time - so any fare change can be traced later.
 */
const pricingAuditSchema = new mongoose.Schema({
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' },
    adminEmail: { type: String, default: '' },
    action: { type: String, enum: ['update', 'reset'], required: true },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

pricingAuditSchema.index({ createdAt: -1 });

module.exports = mongoose.model('pricing_audit', pricingAuditSchema);
