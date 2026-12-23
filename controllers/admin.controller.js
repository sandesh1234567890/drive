const adminModel = require('../models/admin.model');
const captainModel = require('../models/captain.model');
const rideModel = require('../models/ride.model');
const userModel = require('../models/user.model');
const pricingService = require('../services/pricing.service');
const { validationResult } = require('express-validator');

/** POST /admin/login { email, password } */
module.exports.loginAdmin = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    try {
        const { email, password } = req.body;
        const admin = await adminModel.findOne({ email }).select('+password');
        if (!admin) return res.status(401).json({ message: 'Invalid email or password' });
        if (!admin.active) return res.status(403).json({ message: 'This admin account is disabled' });

        const isMatch = await admin.comparePassword(password);
        if (!isMatch) return res.status(401).json({ message: 'Invalid email or password' });

        const token = admin.generateAuthToken();
        res.cookie('token', token);
        return res.status(200).json({
            token,
            admin: { _id: admin._id, name: admin.name, email: admin.email, role: admin.role },
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/** GET /admin/stats - dashboard counters. */
module.exports.dashboardStats = async (req, res) => {
    try {
        const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const [activeTrips, onlineCaptains, unassigned, pendingReview, completedToday, users, captains] =
            await Promise.all([
                rideModel.countDocuments({ status: 'ongoing' }),
                captainModel.countDocuments({ isOnline: true }),
                rideModel.countDocuments({ status: 'pending' }),
                captainModel.countDocuments({ approvalStatus: { $in: ['submitted', 'under_review'] } }),
                rideModel.countDocuments({ status: 'completed', updatedAt: { $gte: dayAgo } }),
                userModel.countDocuments(),
                captainModel.countDocuments(),
            ]);
        return res.status(200).json({ activeTrips, onlineCaptains, unassigned, pendingReview, completedToday, users, captains });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/** GET /admin/captains?approvalStatus=&page=&limit= */
module.exports.listCaptains = async (req, res) => {
    try {
        const { approvalStatus, search } = req.query;
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));

        const filter = {};
        if (approvalStatus) filter.approvalStatus = approvalStatus;
        if (search) {
            filter.$or = [
                { 'fullname.firstname': new RegExp(search, 'i') },
                { email: new RegExp(search, 'i') },
                { phone: new RegExp(search, 'i') },
            ];
        }

        const [captains, total] = await Promise.all([
            captainModel
                .find(filter)
                .select('fullname email phone vehicle approvalStatus rejectionReason documents reviewedAt isOnline createdAt')
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            captainModel.countDocuments(filter),
        ]);
        return res.status(200).json({ captains, total, page, limit });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/**
 * POST /admin/captains/:id/review { decision: 'approve'|'reject', reason? }
 * Records who reviewed and when; a rejection requires a reason.
 */
module.exports.reviewCaptain = async (req, res) => {
    try {
        const { decision, reason } = req.body;
        if (!['approve', 'reject'].includes(decision)) {
            return res.status(400).json({ message: "decision must be 'approve' or 'reject'" });
        }
        if (decision === 'reject' && !String(reason || '').trim()) {
            return res.status(400).json({ message: 'A rejection reason is required' });
        }

        const captain = await captainModel.findById(req.params.id);
        if (!captain) return res.status(404).json({ message: 'Captain not found' });

        const now = new Date();
        if (decision === 'approve') {
            captain.approvalStatus = 'approved';
            captain.rejectionReason = '';
            captain.documents.forEach((doc) => {
                doc.status = 'approved';
                doc.reason = '';
                doc.reviewedAt = now;
                doc.reviewedBy = req.admin._id;
            });
        } else {
            captain.approvalStatus = 'rejected';
            captain.rejectionReason = String(reason).trim().slice(0, 300);
            captain.documents.forEach((doc) => {
                if (doc.status === 'submitted') {
                    doc.status = 'rejected';
                    doc.reason = captain.rejectionReason;
                    doc.reviewedAt = now;
                    doc.reviewedBy = req.admin._id;
                }
            });
        }
        captain.reviewedAt = now;
        captain.reviewedBy = req.admin._id;
        await captain.save();

        return res.status(200).json({
            message: decision === 'approve' ? 'Captain approved' : 'Captain rejected',
            approvalStatus: captain.approvalStatus,
            rejectionReason: captain.rejectionReason,
            reviewedAt: captain.reviewedAt,
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/** GET /admin/trips?status=&page= */
module.exports.listTrips = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const filter = {};
        if (req.query.status) filter.status = req.query.status;

        const [trips, total] = await Promise.all([
            rideModel
                .find(filter)
                .populate('user', 'fullname email phone')
                .populate('captain', 'fullname vehicle phone')
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            rideModel.countDocuments(filter),
        ]);
        return res.status(200).json({ trips, total, page, limit });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

// --- Fares / commission (admin panel → Rates) ----------------

/** GET /admin/pricing */
module.exports.getPricing = async (req, res) => {
    try {
        const pricing = await pricingService.getPricing({ fresh: true });
        return res.status(200).json(pricing);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

/**
 * PUT /admin/pricing { rates?, surge?, commissionPercent? }
 * Partial update - only the fields sent are changed.
 */
module.exports.updatePricing = async (req, res) => {
    try {
        const pricing = await pricingService.updatePricing(req.body || {}, req.admin);
        return res.status(200).json({ message: 'Rates updated', ...pricing });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

/** POST /admin/pricing/reset */
module.exports.resetPricing = async (req, res) => {
    try {
        const pricing = await pricingService.resetPricing(req.admin);
        return res.status(200).json({ message: 'Rates reset to defaults', ...pricing });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

/** GET /admin/pricing/history - who changed which rate and when. */
module.exports.getPricingHistory = async (req, res) => {
    try {
        const entries = await pricingService.listAudit(req.query.limit);
        return res.status(200).json({ entries });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
