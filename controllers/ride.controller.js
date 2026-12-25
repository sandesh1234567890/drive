const rideService = require('../services/ride.service');
const { validationResult } = require('express-validator');
const mapService = require('../services/maps.service');
const { sendMessageToSocketId } = require('../socket');
const rideModel = require('../models/ride.model');
const notificationController = require('../controllers/notification.controller');
const paymentService = require('../services/payment.service');
const pricingService = require('../services/pricing.service');
const { buildRideInvoice } = require('../services/invoice.service');
const mailService = require('../services/mail.service');
const crypto = require('crypto');

module.exports.createRide = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    const { pickup, destination, vehicle, pickupLocation, destinationLocation, distanceKm, durationMin } = req.body;

    // //console.log(req.user._id)

    try {
        const ride = await rideService.createRide({
            user: req.user._id,
            pickup,
            destination,
            vehicle,
            pickupLocation,
            destinationLocation,
            distanceKm,
            durationMin,
        });

        // Geocode for captain dispatch — prefer the coordinates the app
        // already resolved (OSRM/Nominatim on device), fall back to address.
        let pickupCoordinates = null;
        if (pickupLocation && typeof pickupLocation.ltd === 'number' && typeof pickupLocation.lng === 'number') {
            pickupCoordinates = { ltd: pickupLocation.ltd, lng: pickupLocation.lng };
        } else {
            try {
                pickupCoordinates = await mapService.getAddressCoordinates(pickup);
            } catch (geoErr) {
                console.error('Pickup geocode failed:', geoErr.message);
            }
        }

        let captainsInRadius = [];
        if (pickupCoordinates) {
            try {
                // Configurable dispatch radius (default 5 km, env override).
                // Only online + active captains are offered the ride.
                const radius = Number(process.env.DISPATCH_RADIUS_KM || 5);
                captainsInRadius = await mapService.getCaptainsInTheRadius(pickupCoordinates.ltd, pickupCoordinates.lng, radius);
            } catch (e) {
                console.error('Captain radius query failed:', e.message);
            }
        }

        // Respond first so the rider receives the OTP, then strip it from the
        // in-memory doc before it is broadcast to nearby captains.
        res.status(201).json(ride);

        ride.otp = ""

        const rideWithUser = await rideModel.findOne({ _id: ride._id }).populate('user');
        // //console.log(rideWithUser);
        captainsInRadius.map(captain => {

            sendMessageToSocketId(captain.socketId, {
                event: 'new-ride',
                data: rideWithUser
            })

            // Notify captain of new ride request
            notificationController.notifyNewRideRequest(captain._id, rideWithUser);
        })

    } catch (err) {

        //console.log(err);
        return res.status(500).json({ message: err.message });
    }

};

module.exports.getFare = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    const { pickup, destination } = req.query;

    try {
        const fare = await rideService.getFare(pickup, destination);
        return res.status(200).json(fare);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
}

// Public: the app uses these (admin-managed) rates for its upfront estimate
// so the quote matches the fare the server stores at booking.
module.exports.getPricing = async (req, res) => {
    try {
        const { rates, surge } = await pricingService.getPricing();
        return res.status(200).json({ rates, surge, currency: 'INR' });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
}

module.exports.confirmRide = async (req, res) => {
    // //console.log("ride confirmation sent")
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    const { rideId } = req.body;

    try {
        const ride = await rideService.confirmRide({ rideId, captain: req.captain });
        // //console.log(ride.user.socketId)
        // //console.log(ride.user.socketId)
        sendMessageToSocketId(ride.user.socketId, {
            event: 'ride-confirmed',
            data: ride
        })

        // Notify rider that captain accepted
        notificationController.notifyRideAccepted(ride, req.captain);

        return res.status(200).json(ride);
    } catch (err) {
        if (err.code === 'RIDE_NOT_FOUND') {
            return res.status(404).json({ message: err.message });
        }

        if (err.code === 'RIDE_UNAVAILABLE') {
            return res.status(409).json({ message: err.message });
        }

        return res.status(500).json({ message: err.message });
    }
};

module.exports.startRide = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    const { rideId, otp } = req.query;

    try {
        const ride = await rideService.startRide({ rideId, otp, captain: req.captain });

        // //console.log(ride);

        sendMessageToSocketId(ride.user.socketId, {
            event: 'ride-started',
            data: ride
        })

        // Notify rider that ride started
        notificationController.notifyRideStarted(ride, req.captain);

        return res.status(200).json(ride);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
}

module.exports.endRide = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    const { rideId } = req.body;

    try {
        const ride = await rideService.endRide({ rideId, captain: req.captain });
        // //console.log("almost final ", ride.user.socketId)
        sendMessageToSocketId(ride.user.socketId, {
            event: 'ride-ended',
            data: ride
        })

        // Notify both rider and captain that ride ended
        notificationController.notifyRideEnded(ride, req.captain);

        return res.status(200).json(ride);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
}

module.exports.getUserHistory = async (req, res) => {
    try {
        const rides = await rideModel.find({ user: req.user._id }).populate('captain', 'fullname vehicle isOnline').sort({ _id: -1 });
        return res.status(200).json(rides);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

module.exports.getCaptainHistory = async (req, res) => {
    try {
        const rides = await rideModel.find({ captain: req.captain._id, status: { $in: ['accepted', 'ongoing', 'completed', 'cancelled'] } })
            .populate('user', 'fullname email').sort({ _id: -1 });
        return res.status(200).json(rides);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

// --- Trip detail / receipt ----------------------------------
module.exports.getRideDetail = async (req, res) => {
    try {
        const { rideId } = req.params;
        const ride = await rideModel.findById(rideId)
            .populate('captain', 'fullname vehicle isOnline')
            .populate('user', 'fullname email')
            .select('+otp');
        if (!ride) return res.status(404).json({ message: 'Ride not found' });

        const isRider = req.user && String(ride.user?._id || ride.user) === String(req.user._id);
        const isCaptain = req.captain && String(ride.captain?._id || ride.captain) === String(req.captain._id);
        if (!isRider && !isCaptain) return res.status(403).json({ message: 'Not authorized for this ride' });

        // The rider needs the OTP to show the captain while the trip is still
        // waiting to start (including when reopening from history). Strip it
        // as soon as the trip is underway or over.
        const payload = ride.toObject();
        if (!['pending', 'accepted'].includes(payload.status)) delete payload.otp;

        return res.status(200).json(payload);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

// --- Invoice by email ---------------------------------------
module.exports.sendInvoice = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    try {
        const ride = await rideModel.findById(req.body.rideId)
            .populate('captain', 'fullname email vehicle')
            .populate('user', 'fullname email');
        if (!ride) return res.status(404).json({ message: 'Ride not found' });

        const isRider = req.user && String(ride.user?._id || ride.user) === String(req.user._id);
        const isCaptain = req.captain && String(ride.captain?._id || ride.captain) === String(req.captain._id);
        if (!isRider && !isCaptain) return res.status(403).json({ message: 'Not authorized for this ride' });

        if (!['completed', 'cancelled'].includes(ride.status)) {
            return res.status(400).json({ message: 'The invoice is available once the trip ends' });
        }

        const forCaptain = Boolean(req.captain);
        const account = forCaptain ? ride.captain : ride.user;
        // Always the account's own address - never an arbitrary recipient,
        // so the endpoint cannot be abused as a mail relay.
        const to = String((account && account.email) || '').trim().toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(to)) {
            return res.status(400).json({ message: 'No email address on file for this account' });
        }

        const invoice = buildRideInvoice(ride, { forCaptain });

        let result;
        try {
            result = await mailService.sendMail({ to, subject: invoice.subject, html: invoice.html, text: invoice.text });
        } catch (mailErr) {
            return res.status(502).json({ message: 'The mail provider rejected the invoice. Try again later.', error: mailErr.message });
        }

        await rideModel.updateOne({ _id: ride._id }, { invoiceSentAt: new Date(), invoiceSentTo: to });

        return res.status(200).json({
            message: result.delivered ? 'Invoice emailed' : 'SMTP is not configured - invoice saved for preview',
            invoiceNumber: invoice.invoiceNumber,
            to,
            ...result
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

// --- Cancel (rider or captain) ------------------------------
module.exports.cancelRide = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const by = req.captain ? 'captain' : 'user';
    const actor = req.captain || req.user;
    try {
        const ride = await rideService.cancelRide({ rideId: req.body.rideId, user: actor, by, reason: req.body.reason });

        // Tell everyone in the ride room so both apps react instantly
        sendMessageToSocketId(ride.user?.socketId, { event: 'ride-cancelled', data: ride });
        if (ride.captain?.socketId) {
            sendMessageToSocketId(ride.captain.socketId, { event: 'ride-cancelled', data: ride });
        }

        // Notify both parties of cancellation
        notificationController.notifyRideCancelled(ride, by);

        return res.status(200).json(ride);
    } catch (err) {
        if (err.code === 'RIDE_STARTED') return res.status(409).json({ message: err.message });
        return res.status(400).json({ message: err.message });
    }
};

// --- Rate + tip ---------------------------------------------
module.exports.rateRide = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const by = req.captain ? 'captain' : 'user';
    const actor = req.captain || req.user;
    try {
        const ride = await rideService.rateRide({
            rideId: req.body.rideId,
            user: actor,
            by,
            rating: req.body.rating,
            review: req.body.review,
            tip: req.body.tip,
        });
        return res.status(200).json(ride);
    } catch (err) {
        return res.status(400).json({ message: err.message });
    }
};

// --- Safety: trip sharing -----------------------------------
// Rider creates (or reuses) a time-limited read-only link.
module.exports.createShareToken = async (req, res) => {
    try {
        const { rideId } = req.params;
        const ride = await rideModel.findById(rideId);
        if (!ride) return res.status(404).json({ message: 'Ride not found' });

        const isRider = req.user && String(ride.user) === String(req.user._id);
        if (!isRider) return res.status(403).json({ message: 'Only the rider can share this trip' });
        if (['completed', 'cancelled', 'rejected'].includes(ride.status)) {
            return res.status(409).json({ message: 'This trip is already over' });
        }

        // Reuse an unexpired token so repeated taps return the same link.
        if (!ride.shareToken || !ride.shareTokenExpiresAt || ride.shareTokenExpiresAt.getTime() < Date.now()) {
            ride.shareToken = crypto.randomBytes(24).toString('hex');
            ride.shareTokenExpiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours
            await ride.save();
        }

        return res.status(200).json({
            shareToken: ride.shareToken,
            expiresAt: ride.shareTokenExpiresAt,
            shareUrl: `${req.protocol}://${req.get('host')}/rides/share/${ride.shareToken}`,
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

// Public, read-only view of a shared trip. Deliberately minimal:
// no rider identity, no phone numbers, no fare, no OTP.
module.exports.getSharedRide = async (req, res) => {
    try {
        const { token } = req.params;
        if (!token || token.length < 20) return res.status(404).json({ message: 'Trip link not found' });

        const ride = await rideModel
            .findOne({ shareToken: token })
            .populate('captain', 'fullname vehicle');
        if (!ride) return res.status(404).json({ message: 'Trip link not found' });
        if (!ride.shareTokenExpiresAt || ride.shareTokenExpiresAt.getTime() < Date.now()) {
            return res.status(410).json({ message: 'This trip link has expired' });
        }

        const captainName = ride.captain?.fullname?.firstname || null;
        const vehicle = ride.captain?.vehicle
            ? `${ride.captain.vehicle.color} ${ride.captain.vehicle.vehicleType} · ${ride.captain.vehicle.plate}`
            : null;

        const payload = {
            status: ride.status,
            pickup: ride.pickup,
            destination: ride.destination,
            captainName,
            vehicle,
            updatedAt: ride.updatedAt,
            expiresAt: ride.shareTokenExpiresAt,
        };

        // Browsers get a tiny readable page; apps get JSON.
        if ((req.get('accept') || '').includes('text/html')) {
            const esc = (v) => String(v ?? '—').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
            return res.status(200).send(`<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shared trip</title>
<style>body{font-family:system-ui,sans-serif;background:#0b0b0b;color:#fff;margin:0;padding:24px}
.card{max-width:420px;margin:auto;background:#151515;border:1px solid #262626;border-radius:16px;padding:20px}
h1{font-size:18px;margin:0 0 14px}.row{margin:10px 0}.k{color:#9a9a9a;font-size:12px;text-transform:uppercase;letter-spacing:.5px}
.v{font-size:15px;margin-top:2px}.badge{display:inline-block;background:#0f2e1c;color:#3ddc84;padding:4px 10px;border-radius:999px;font-size:12px}</style></head>
<body><div class="card"><h1>Shared trip</h1>
<div class="row"><span class="badge">${esc(payload.status)}</span></div>
<div class="row"><div class="k">Pickup</div><div class="v">${esc(payload.pickup)}</div></div>
<div class="row"><div class="k">Destination</div><div class="v">${esc(payload.destination)}</div></div>
<div class="row"><div class="k">Captain</div><div class="v">${esc(payload.captainName)}</div></div>
<div class="row"><div class="k">Vehicle</div><div class="v">${esc(payload.vehicle)}</div></div>
<div class="row"><div class="k">Link expires</div><div class="v">${esc(new Date(payload.expiresAt).toLocaleString())}</div></div>
</div></body></html>`);
        }
        return res.status(200).json(payload);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

// --- Online payments (Razorpay) ------------------------------
// The server owns the payment state: the app can never mark a ride paid.

module.exports.getPaymentConfig = (req, res) => {
    return res.status(200).json({
        enabled: paymentService.isConfigured(),
        provider: 'razorpay',
        currency: 'INR',
    });
};

module.exports.createPaymentOrder = async (req, res) => {
    try {
        const ride = await rideModel.findById(req.params.rideId);
        if (!ride) return res.status(404).json({ message: 'Ride not found' });
        const isRider = req.user && String(ride.user) === String(req.user._id);
        if (!isRider) return res.status(403).json({ message: 'Only the rider can pay for this trip' });
        if (ride.status === 'cancelled') return res.status(409).json({ message: 'This trip was cancelled' });

        // Idempotent: one order per ride, one paid state.
        if (ride.paymentStatus === 'paid') {
            return res.status(200).json({ alreadyPaid: true, paymentStatus: 'paid' });
        }
        if (ride.orderId) {
            return res.status(200).json({
                orderId: ride.orderId,
                amountPaise: Math.round(Number(ride.fare) * 100),
                currency: 'INR',
                keyId: process.env.RAZORPAY_KEY_ID,
            });
        }

        const amountPaise = Math.round(Number(ride.fare) * 100);
        const order = await paymentService.createOrder({ amountPaise, receipt: `ride_${ride._id}` });
        ride.orderId = order.id;
        ride.paymentStatus = 'pending';
        ride.paymentMethod = 'upi';
        await ride.save();
        return res.status(200).json({
            orderId: order.id,
            amountPaise,
            currency: 'INR',
            keyId: process.env.RAZORPAY_KEY_ID,
        });
    } catch (err) {
        if (err.code === 'GATEWAY_NOT_CONFIGURED') {
            return res.status(503).json({ message: err.message, enabled: false });
        }
        return res.status(500).json({ message: err.message });
    }
};

module.exports.verifyPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
        const ride = await rideModel.findById(req.params.rideId);
        if (!ride) return res.status(404).json({ message: 'Ride not found' });
        const isRider = req.user && String(ride.user) === String(req.user._id);
        if (!isRider) return res.status(403).json({ message: 'Only the rider can confirm this payment' });

        if (ride.paymentStatus === 'paid') {
            return res.status(200).json({ message: 'Already paid', paymentStatus: 'paid' });
        }
        if (!ride.orderId || ride.orderId !== razorpay_order_id) {
            return res.status(400).json({ message: 'Payment order does not match this trip' });
        }

        const valid = paymentService.verifySignature({
            orderId: razorpay_order_id,
            paymentId: razorpay_payment_id,
            signature: razorpay_signature,
        });
        if (!valid) {
            ride.paymentStatus = 'failed';
            await ride.save();
            return res.status(400).json({ message: 'Payment could not be verified', paymentStatus: 'failed' });
        }

        ride.paymentId = razorpay_payment_id;
        ride.signature = razorpay_signature;
        ride.paymentStatus = 'paid';
        ride.paidAt = new Date();
        await ride.save();
        return res.status(200).json({ message: 'Payment verified', paymentStatus: 'paid' });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};
