const http = require('http');
const mongoose = require('mongoose');
const app = require('./app');
const { initializeSocket } = require('./socket');
const adminModel = require('./models/admin.model');
const port = process.env.PORT || 4000;

const server = http.createServer(app);

initializeSocket(server);

/**
 * Creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD when the admin
 * collection is empty. Does nothing when the env vars are missing.
 */
async function ensureBootstrapAdmin() {
    const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || '';
    if (!email || password.length < 8) return;
    try {
        await mongoose.connection.asPromise();
        if (await adminModel.findOne({ email })) return;
        if ((await adminModel.countDocuments()) > 0) {
            console.log('[admin] bootstrap skipped: an admin already exists');
            return;
        }
        const passwordHash = await adminModel.hashPassword(password);
        await adminModel.create({
            email,
            password: passwordHash,
            name: process.env.ADMIN_NAME || 'Admin',
            role: 'super_admin',
        });
        console.log(`[admin] bootstrap admin created for ${email}`);
    } catch (error) {
        console.error('[admin] bootstrap failed:', error.message);
    }
}

server.listen(port, () => {
    console.log(`Server running on port ${port}`);
    ensureBootstrapAdmin();
});