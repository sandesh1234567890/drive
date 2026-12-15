const settlementModel = require('../models/settlement.model');
const rideModel = require('../models/ride.model');

/**
 * POST /admin/settlements/run { from?, to? }
 * Groups completed, unsettled rides of the period into one statement per
 * captain. Defaults to the last 7 days. Safe to re-run: already settled
 * rides are skipped.
 */
module.exports.runSettlements = async (req, res) => {
    try {
        const end = req.body.to ? new Date(req.body.to) : new Date();
        const start = req.body.from ? new Date(req.body.from) : new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
        if (isNaN(start) || isNaN(end) || start >= end) {
            return res.status(400).json({ message: 'Send a valid from/to range' });
        }

        const rides = await rideModel.find({
            status: 'completed',
            captain: { $ne: null },
            settlement: null,
            updatedAt: { $gte: start, $lte: end },
        }).select('captain fare commissionAmount driverNetAmount paymentMethod updatedAt');

        if (rides.length === 0) {
            return res.status(200).json({ message: 'No unsettled rides in this period', created: 0 });
        }

        const byCaptain = new Map();
        for (const ride of rides) {
            const key = String(ride.captain);
            if (!byCaptain.has(key)) byCaptain.set(key, []);
            byCaptain.get(key).push(ride);
        }

        const created = [];
        for (const [captainId, captainRides] of byCaptain) {
            let grossTotal = 0, commissionTotal = 0, netTotal = 0, cashCollected = 0, onlineCollected = 0;
            const lines = captainRides.map((ride) => {
                const gross = Number(ride.fare) || 0;
                const commission = Number(ride.commissionAmount) || 0;
                const net = Number(ride.driverNetAmount) || Math.round((gross - commission) * 100) / 100;
                grossTotal += gross;
                commissionTotal += commission;
                netTotal += net;
                if ((ride.paymentMethod || 'cash') === 'cash') cashCollected += gross;
                else onlineCollected += gross;
                return { ride: ride._id, gross, commission, net, paymentMethod: ride.paymentMethod || 'cash', completedAt: ride.updatedAt };
            });

            const settlement = await settlementModel.create({
                captain: captainId,
                periodStart: start,
                periodEnd: end,
                lines,
                grossTotal: Math.round(grossTotal * 100) / 100,
                commissionTotal: Math.round(commissionTotal * 100) / 100,
                netTotal: Math.round(netTotal * 100) / 100,
                cashCollected: Math.round(cashCollected * 100) / 100,
                onlineCollected: Math.round(onlineCollected * 100) / 100,
                status: 'accrued',
            });

            await rideModel.updateMany(
                { _id: { $in: captainRides.map((r) => r._id) } },
                { settlement: settlement._id }
            );
            created.push(settlement._id);
        }

        return res.status(200).json({ created: created.length, settlementIds: created });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/** GET /admin/settlements?status=&page=&limit= */
module.exports.listSettlements = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const filter = {};
        if (req.query.status) filter.status = req.query.status;

        const [settlements, total] = await Promise.all([
            settlementModel.find(filter)
                .populate('captain', 'fullname vehicle phone')
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            settlementModel.countDocuments(filter),
        ]);
        return res.status(200).json({ settlements, total, page, limit });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/** POST /admin/settlements/:id/approve */
module.exports.approveSettlement = async (req, res) => {
    try {
        const settlement = await settlementModel.findById(req.params.id);
        if (!settlement) return res.status(404).json({ message: 'Settlement not found' });
        if (!['accrued', 'held'].includes(settlement.status)) {
            return res.status(409).json({ message: `Cannot approve a ${settlement.status} settlement` });
        }
        settlement.status = 'approved';
        settlement.approvedBy = req.admin._id;
        await settlement.save();
        return res.status(200).json({ message: 'Settlement approved', status: settlement.status });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/** POST /admin/settlements/:id/pay { payoutRef } */
module.exports.paySettlement = async (req, res) => {
    try {
        const payoutRef = String(req.body.payoutRef || '').trim();
        if (!payoutRef) return res.status(400).json({ message: 'A payout reference is required' });

        const settlement = await settlementModel.findById(req.params.id);
        if (!settlement) return res.status(404).json({ message: 'Settlement not found' });
        if (!['approved', 'payable'].includes(settlement.status)) {
            return res.status(409).json({ message: `Cannot pay a ${settlement.status} settlement. Approve it first.` });
        }
        settlement.status = 'paid';
        settlement.payoutRef = payoutRef;
        settlement.payoutAt = new Date();
        settlement.paidBy = req.admin._id;
        await settlement.save();
        return res.status(200).json({ message: 'Settlement marked paid', status: settlement.status });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/** GET /captain/settlements - the captain's own statements. */
module.exports.getCaptainSettlements = async (req, res) => {
    try {
        const settlements = await settlementModel
            .find({ captain: req.captain._id })
            .select('periodStart periodEnd grossTotal commissionTotal netTotal cashCollected onlineCollected status payoutRef payoutAt createdAt')
            .sort({ createdAt: -1 })
            .limit(20);
        return res.status(200).json({ settlements });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};
