const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');

const adminSchema = new mongoose.Schema({
    name: {
        type: String,
        default: 'Admin'
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true
    },
    password: {
        type: String,
        required: true,
        select: false
    },
    role: {
        type: String,
        enum: ['super_admin', 'operations', 'support', 'finance'],
        default: 'operations'
    },
    active: {
        type: Boolean,
        default: true
    }
}, { timestamps: true });

adminSchema.methods.generateAuthToken = function () {
    return jwt.sign(
        { _id: this._id, role: this.role, admin: true },
        process.env.JWT_SECRET,
        { expiresIn: '12h' }
    );
};

adminSchema.methods.comparePassword = async function (password) {
    return await bcrypt.compare(password, this.password);
};

adminSchema.statics.hashPassword = async function (password) {
    return await bcrypt.hash(password, 10);
};

const adminModel = mongoose.model('admin', adminSchema);
module.exports = adminModel;
