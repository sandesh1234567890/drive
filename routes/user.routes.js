const express = require('express');
const { body } = require('express-validator')
const userController = require('../controllers/user.controller');
const otpController = require('../controllers/otp.controller');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');

// --- Phone OTP sign in (see PRODUCTION_PLAN.md phase 1) ---
router.post('/otp/request', [
    body('phone').isString().isLength({ min: 10 }).withMessage('Enter your mobile number')
], (req, res) => {
    otpController.requestUserOtp(req, res);
});

router.post('/otp/verify', [
    body('phone').isString().isLength({ min: 10 }).withMessage('Enter your mobile number'),
    body('otp').isLength({ min: 6, max: 6 }).withMessage('Enter the 6-digit code')
], (req, res) => {
    otpController.verifyUserOtp(req, res);
});

router.post('/register', [
    body('email').isEmail().withMessage('Please enter a valid email'),
    body('fullname.firstname').isLength({ min: 3 }).withMessage('First name must be at least 3 characters long'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long')
], (req, res) => {
    // //console.log("Registering user");
    userController.registerUser(req, res);
});

router.post('/login', [
    body('email').isEmail().withMessage('Please enter a valid email'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long')
], (req, res) => {
    userController.loginUser(req, res);
});

router.get('/profile', authMiddleware.authUser, (req, res) => {
    userController.getUserProfile(req, res);
});

router.get('/logout', authMiddleware.authUser, (req, res) => {
    userController.logoutUser(req, res);
});

// Account deletion (keeps trip/payment history, removes the account)
router.delete('/me', authMiddleware.authUser, (req, res) => {
    userController.deleteAccount(req, res);
});

router.get('/', (req, res) => {
    res.send('Hello World');
});

module.exports = router;