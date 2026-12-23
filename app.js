const express = require('express');
const cors = require('cors');
const json = require('body-parser').json;
const urlencoded = require('body-parser').urlencoded;
const path = require('path');
const app = express();
const dotenv = require('dotenv');
const connectToDb = require('./db/db');
const userRoutes = require('./routes/user.routes');
const captainRoutes = require('./routes/captain.routes');
const notificationRoutes = require('./routes/notification.routes');
const cookieParser = require('cookie-parser');
const mapRoutes = require('./routes/maps.routes');
const rideRoutes = require('./routes/ride.routes');
const adminRoutes = require('./routes/admin.routes');
connectToDb();

dotenv.config();

app.use(cors());
// Document uploads travel as small inline images, so allow a larger body.
app.use(json({ limit: '8mb' }));
app.use(urlencoded({ extended: true, limit: '8mb' }));
app.use(cookieParser());

app.get('/', (req, res) => {
    res.send('Hello World');
});

app.use('/users', userRoutes);
app.use('/captain', captainRoutes);
app.use('/notifications', notificationRoutes);
app.use('/maps', mapRoutes);
app.use('/rides', rideRoutes);
app.use('/admin', adminRoutes);
// Admin web panel (static, no build step): open /admin/ in a browser.
app.use('/admin', express.static(path.join(__dirname, 'public', 'admin')));
// Invoice previews saved when SMTP is not configured (see services/mail.service.js)
app.use('/invoices', express.static(path.join(__dirname, 'public', 'invoices')));

module.exports = app;