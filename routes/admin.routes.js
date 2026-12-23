const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const adminController = require('../controllers/admin.controller');
const settlementController = require('../controllers/settlement.controller');
const authMiddleware = require('../middlewares/auth.middleware');

router.post('/login', [
    body('email').isEmail().withMessage('Please enter a valid email'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long'),
], adminController.loginAdmin);

router.get('/stats', authMiddleware.authAdmin, adminController.dashboardStats);

router.get('/captains', authMiddleware.authAdmin, adminController.listCaptains);

// Document review is limited to operations and super admins.
router.post(
    '/captains/:id/review',
    authMiddleware.authAdmin,
    authMiddleware.adminRoles('super_admin', 'operations'),
    adminController.reviewCaptain
);

router.get('/trips', authMiddleware.authAdmin, adminController.listTrips);

// --- fares / commission (Rates tab) ---
// Everyone can read; only super admins can change money-related settings.
router.get('/pricing', authMiddleware.authAdmin, adminController.getPricing);
router.get('/pricing/history', authMiddleware.authAdmin, adminController.getPricingHistory);
router.put(
    '/pricing',
    authMiddleware.authAdmin,
    authMiddleware.adminRoles('super_admin'),
    adminController.updatePricing
);
router.post(
    '/pricing/reset',
    authMiddleware.authAdmin,
    authMiddleware.adminRoles('super_admin'),
    adminController.resetPricing
);

// --- settlements (finance / super admin) ---
router.post(
    '/settlements/run',
    authMiddleware.authAdmin,
    authMiddleware.adminRoles('finance', 'super_admin'),
    settlementController.runSettlements
);
router.get('/settlements', authMiddleware.authAdmin, settlementController.listSettlements);
router.post(
    '/settlements/:id/approve',
    authMiddleware.authAdmin,
    authMiddleware.adminRoles('finance', 'super_admin'),
    settlementController.approveSettlement
);
router.post(
    '/settlements/:id/pay',
    authMiddleware.authAdmin,
    authMiddleware.adminRoles('finance', 'super_admin'),
    settlementController.paySettlement
);

module.exports = router;
