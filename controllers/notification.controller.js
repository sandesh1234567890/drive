const notificationModel = require("../models/notification.model");
const userModel = require("../models/user.model");
const captainModel = require("../models/captain.model");
const { sendMessageToSocketId } = require("../socket");

/**
 * Create a notification and emit it via socket if recipient is online.
 */
module.exports.createNotification = async ({ recipientId, recipientModel, title, body, type, rideId, data = {} }) => {
    try {
        const notification = await notificationModel.create({
            recipient: recipientId,
            recipientModel,
            title,
            body,
            type,
            ride: rideId || null,
            data
        });

        // Look up the recipient's socketId for real-time delivery
        let socketId = null;
        if (recipientModel === 'user') {
            const user = await userModel.findById(recipientId).select('socketId');
            socketId = user?.socketId || null;
        } else if (recipientModel === 'captain') {
            const captain = await captainModel.findById(recipientId).select('socketId');
            socketId = captain?.socketId || null;
        }

        // Emit via socket for real-time delivery if recipient is online
        if (socketId) {
            const payload = {
                _id: notification._id,
                title,
                body,
                type,
                rideId,
                data,
                createdAt: notification.createdAt,
                read: false
            };

            sendMessageToSocketId(socketId, {
                event: 'notification',
                data: payload
            });
        }

        return notification;
    } catch (err) {
        console.error('Notification creation failed:', err.message);
        return null;
    }
};

/**
 * Get notifications for a user/captain with pagination.
 */
module.exports.getNotifications = async (req, res) => {
    try {
        const { recipientId, recipientModel } = req.query;
        if (!recipientId || !recipientModel) {
            return res.status(400).json({ message: 'recipientId and recipientModel are required' });
        }

        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const skip = (page - 1) * limit;

        const notifications = await notificationModel.find({
            recipient: recipientId,
            recipientModel
        })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean();

        const unreadCount = await notificationModel.countDocuments({
            recipient: recipientId,
            recipientModel,
            read: false
        });

        return res.status(200).json({
            notifications,
            unreadCount,
            page,
            limit,
            hasMore: notifications.length === limit
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

/**
 * Mark a notification as read.
 */
module.exports.markAsRead = async (req, res) => {
    try {
        const { notificationId } = req.params;
        const { recipientId, recipientModel } = req.body;

        const notification = await notificationModel.findOneAndUpdate(
            { _id: notificationId, recipient: recipientId, recipientModel },
            { read: true },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({ message: 'Notification not found' });
        }

        return res.status(200).json({ message: 'Marked as read', notification });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

/**
 * Mark all notifications as read for a recipient.
 */
module.exports.markAllAsRead = async (req, res) => {
    try {
        const { recipientId, recipientModel } = req.body;

        await notificationModel.updateMany(
            { recipient: recipientId, recipientModel, read: false },
            { read: true }
        );

        return res.status(200).json({ message: 'All notifications marked as read' });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

/**
 * Helper: notify ride created (to nearby captains - handled in ride controller)
 * Helper: notify ride accepted (to rider)
 */
module.exports.notifyRideAccepted = async (ride, captain) => {
    return await module.exports.createNotification({
        recipientId: ride.user,
        recipientModel: 'user',
        title: 'Captain accepted your ride',
        body: `${captain.fullname.firstname} is on the way to pick you up.`,
        type: 'ride_accepted',
        rideId: ride._id,
        data: { captainId: captain._id, captainName: captain.fullname.firstname }
    });
};

/**
 * Helper: notify ride started (to rider)
 */
module.exports.notifyRideStarted = async (ride, captain) => {
    return await module.exports.createNotification({
        recipientId: ride.user,
        recipientModel: 'user',
        title: 'Ride started',
        body: `Your trip with ${captain.fullname.firstname} has begun.`,
        type: 'ride_started',
        rideId: ride._id,
        data: { captainId: captain._id }
    });
};

/**
 * Helper: notify ride ended (to rider and captain)
 */
module.exports.notifyRideEnded = async (ride, captain) => {
    const riderNotif = await module.exports.createNotification({
        recipientId: ride.user,
        recipientModel: 'user',
        title: 'Ride completed',
        body: `Your trip has ended. Fare: ₹${ride.fare}. Rate your captain.`,
        type: 'ride_ended',
        rideId: ride._id,
        data: { fare: ride.fare, captainId: captain._id }
    });

    const captainNotif = await module.exports.createNotification({
        recipientId: captain._id,
        recipientModel: 'captain',
        title: 'Ride completed',
        body: `Trip completed. You earned ₹${ride.fare}.`,
        type: 'ride_ended',
        rideId: ride._id,
        data: { fare: ride.fare, riderId: ride.user }
    });

    return { riderNotif, captainNotif };
};

/**
 * Helper: notify ride cancelled (to both parties)
 */
module.exports.notifyRideCancelled = async (ride, cancelledBy) => {
    const title = cancelledBy === 'captain' ? 'Captain cancelled your ride' : 'Ride cancelled';
    const body = cancelledBy === 'captain'
        ? 'The captain cancelled the ride. You can book again.'
        : 'Your ride has been cancelled.';

    const riderNotif = ride.user ? await module.exports.createNotification({
        recipientId: ride.user,
        recipientModel: 'user',
        title,
        body,
        type: 'ride_cancelled',
        rideId: ride._id,
        data: { cancelledBy }
    }) : null;

    const captainNotif = ride.captain ? await module.exports.createNotification({
        recipientId: ride.captain,
        recipientModel: 'captain',
        title,
        body,
        type: 'ride_cancelled',
        rideId: ride._id,
        data: { cancelledBy }
    }) : null;

    return { riderNotif, captainNotif };
};

/**
 * Helper: notify new ride request (to captain)
 */
module.exports.notifyNewRideRequest = async (captainId, ride) => {
    return await module.exports.createNotification({
        recipientId: captainId,
        recipientModel: 'captain',
        title: 'New ride request',
        body: `${ride.pickup} → ${ride.destination} · ₹${ride.fare}`,
        type: 'ride_request',
        rideId: ride._id,
        data: { rideId: ride._id, pickup: ride.pickup, destination: ride.destination, fare: ride.fare }
    });
};
