const userModel = require('../models/user.model');
const captainModel = require('../models/captain.model');
const otpService = require('../services/otp.service');

function otpFailure(res, result) {
    return res.status(result.status || 400).json({
        message: result.message || 'Could not complete OTP request',
        ...(result.retryAfterMs ? { retryAfterMs: result.retryAfterMs } : {}),
        ...(result.attemptsLeft !== undefined ? { attemptsLeft: result.attemptsLeft } : {})
    });
}

/**
 * POST /users/otp/request  { phone }
 * Creates and sends a login code. Outside production, when no SMS provider is
 * configured, the code is returned as devOtp so the app stays testable.
 */
module.exports.requestUserOtp = async (req, res) => {
    try {
        const result = await otpService.requestOtp(req.body.phone);
        if (!result.ok) return otpFailure(res, result);
        return res.status(200).json({
            message: result.message,
            sent: result.sent,
            ...(result.devOtp ? { devOtp: result.devOtp } : {})
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/**
 * POST /users/otp/verify  { phone, otp, name? }
 * Logs the rider in. A new phone creates a rider account on first login.
 */
module.exports.verifyUserOtp = async (req, res) => {
    try {
        const verified = await otpService.verifyOtp(req.body.phone, req.body.otp);
        if (!verified.ok) return otpFailure(res, verified);

        let user = await userModel.findOne({ phone: verified.phone });
        if (!user) {
            const name = String(req.body.name || '').trim();
            const firstname = (name.split(' ')[0] || 'Rider').slice(0, 40);
            const lastname = name.split(' ').slice(1).join(' ').slice(0, 40);
            try {
                user = await userModel.create({
                    fullname: { firstname: firstname.length >= 3 ? firstname : 'Rider', lastname },
                    phone: verified.phone
                });
            } catch (error) {
                if (error && error.code === 11000) {
                    // Race: another request created the same phone account first.
                    user = await userModel.findOne({ phone: verified.phone });
                } else {
                    throw error;
                }
            }
        }
        if (!user) return res.status(500).json({ message: 'Could not create account' });

        const token = user.generateAuthToken();
        res.cookie('token', token);
        return res.status(200).json({ user, token, isNewUser: !user.createdAt || Date.now() - new Date(user.createdAt).getTime() < 10000 });
    } catch (error) {
        if (error && (error.name === 'ValidationError' || error.code === 11000)) {
            return res.status(400).json({ message: 'Could not complete sign in with this number' });
        }
        return res.status(500).json({ error: error.message });
    }
};

/**
 * POST /captain/otp/request  { phone }
 */
module.exports.requestCaptainOtp = async (req, res) => {
    try {
        const result = await otpService.requestOtp(req.body.phone);
        if (!result.ok) return otpFailure(res, result);
        return res.status(200).json({
            message: result.message,
            sent: result.sent,
            ...(result.devOtp ? { devOtp: result.devOtp } : {})
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/**
 * POST /captain/otp/verify  { phone, otp }
 * Drivers are onboarded through the documents flow, so OTP login only works
 * for an existing captain account.
 */
module.exports.verifyCaptainOtp = async (req, res) => {
    try {
        const verified = await otpService.verifyOtp(req.body.phone, req.body.otp);
        if (!verified.ok) return otpFailure(res, verified);

        const captain = await captainModel.findOne({ phone: verified.phone });
        if (!captain) {
            return res.status(404).json({
                message: 'No captain account with this number. Sign up as a captain first.'
            });
        }

        const token = captain.generateAuthToken();
        res.cookie('token', token);
        return res.status(200).json({ token, captain });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};
