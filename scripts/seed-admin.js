/**
 * Creates the first admin account from env values.
 *
 *   $env:ADMIN_EMAIL="admin@viocity.app"
 *   $env:ADMIN_PASSWORD="change-me-now"
 *   npm run seed:admin
 *
 * Safe to re-run: it never overwrites an existing admin.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectToDb = require('../db/db');
const adminModel = require('../models/admin.model');

(async () => {
    const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || '';
    if (!email || password.length < 8) {
        console.error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 8 characters first.');
        process.exit(1);
    }

    connectToDb();
    await mongoose.connection.asPromise();

    const existing = await adminModel.findOne({ email });
    if (existing) {
        console.log(`Admin already exists: ${email}`);
        await mongoose.disconnect();
        return;
    }

    const passwordHash = await adminModel.hashPassword(password);
    await adminModel.create({
        email,
        password: passwordHash,
        name: process.env.ADMIN_NAME || 'Admin',
        role: 'super_admin',
    });
    console.log(`Admin created: ${email}`);
    await mongoose.disconnect();
})().catch(async (error) => {
    console.error('Seed failed:', error.message);
    try { await mongoose.disconnect(); } catch (_) {}
    process.exit(1);
});
