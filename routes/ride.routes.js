const express = require('express');
const router = express.Router();
const rideController = require('../controllers/ride.controller');
const { body, query } = require('express-validator');
const authMiddleware = require('../middlewares/auth.middleware');

router.post('/create',
    authMiddleware.authUser,
    body('pickup').isString().notEmpty().isLength({ min: 3 }).withMessage('Invalid Pickup Address'),
    body('destination').isString().notEmpty().isLength({ min: 3 }).withMessage('Invalid Destination Address'),
    body('vehicle').isString().notEmpty().isIn(['auto', 'car', 'moto', 'premier', 'sedan', 'xl']).withMessage('Invalid Vehicle Type'),
    body('pickupLocation').optional().isObject().withMessage('Invalid pickup location'),
    body('destinationLocation').optional().isObject().withMessage('Invalid destination location'),
    body('distanceKm').optional().isFloat({ gt: 0 }).withMessage('Invalid distance'),
    body('durationMin').optional().isFloat({ gt: 0 }).withMessage('Invalid duration'),
    rideController.createRide
)

router.post('/confirm',
    authMiddleware.authCaptain,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    rideController.confirmRide
)

router.get('/start-ride',
    authMiddleware.authCaptain,
    query('rideId').isMongoId().withMessage('Invalid ride id'),
    query('otp').isString().isLength({ min: 6, max: 6 }).withMessage('Invalid OTP'),
    rideController.startRide
)

router.post('/end-ride',
    authMiddleware.authCaptain,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    rideController.endRide
)

router.get('/history',
    authMiddleware.authUser,
    rideController.getUserHistory
)

router.get('/captain-history',
    authMiddleware.authCaptain,
    rideController.getCaptainHistory
)

// Public pricing (admin-managed rates) - must stay above GET /:rideId
router.get('/pricing',
    rideController.getPricing
)

// --- Online payments (server-verified) ---
router.get('/payment/config',
    rideController.getPaymentConfig
)

router.post('/:rideId/payment/order',
    authMiddleware.authUser,
    rideController.createPaymentOrder
)

router.post('/:rideId/payment/verify',
    authMiddleware.authUser,
    body('razorpay_order_id').isString().notEmpty().withMessage('Missing order id'),
    body('razorpay_payment_id').isString().notEmpty().withMessage('Missing payment id'),
    body('razorpay_signature').isString().notEmpty().withMessage('Missing signature'),
    rideController.verifyPayment
)

// Trip invoice by email (rider or captain version)
router.post('/invoice',
    authMiddleware.authEither,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    rideController.sendInvoice
)

// Trip detail / receipt — either side can fetch its own ride
router.get('/:rideId',
    authMiddleware.authEither,
    rideController.getRideDetail
)

// --- Safety: trip sharing ---
// Public read-only share page (no auth, minimal data).
router.get('/share/:token',
    rideController.getSharedRide
)

// Rider creates a time-limited share link for their active trip.
router.post('/:rideId/share',
    authMiddleware.authUser,
    rideController.createShareToken
)

// Cancel a ride — fee rules applied server-side
router.post('/cancel',
    authMiddleware.authEither,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    body('reason').optional().isString().isLength({ max: 200 }).withMessage('Reason is too long'),
    rideController.cancelRide
)

// Rate + tip a completed ride
router.post('/rate',
    authMiddleware.authEither,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be 1-5'),
    body('tip').optional().isInt({ min: 0 }).withMessage('Tip must be 0 or more'),
    rideController.rateRide
)

module.exports = router;
