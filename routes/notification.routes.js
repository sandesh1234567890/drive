const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notification.controller');

// Get notifications for a user or captain
router.get('/', notificationController.getNotifications);

// Mark a single notification as read
router.patch('/:notificationId/read', notificationController.markAsRead);

// Mark all notifications as read
router.patch('/read-all', notificationController.markAllAsRead);

module.exports = router;
