const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');

const captainSchema = new mongoose.Schema({
    fullname: {
        firstname: {
            type: String,
            required: true,
            minlength: [3, 'First name must be at least 3 characters long']
        },
        lastname: {
            type: String,
            default: ''
        }
    },
    email: {
        type: String,
        required: true,
        unique: true,
        sparse: true,
        lowercase: true,
        match: [/\S+@\S+\.\S+/, 'Please enter a valid email'],
        minlength: [6, 'Email must be at least 6 characters long']
    },
    phone: {
        type: String,
        index: { unique: true, sparse: true }
    },
    password: {
        type: String,
        required: true,
    },
    socketId: {
        type: String
    },
    status: {
        type: String,
        enum: ['active', 'inactive'],
        default: 'active'
    },
    // --- onboarding / document verification ---
    approvalStatus: {
        type: String,
        enum: ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended', 'expired'],
        default: 'draft'
    },
    rejectionReason: {
        type: String,
        default: ''
    },
    documents: [{
        kind: {
            type: String,
            enum: ['licence', 'insurance', 'permit', 'puc', 'rc', 'aadhaar', 'selfie'],
            required: true
        },
        number: { type: String, default: '' },
        expiry: { type: Date },
        fileUrl: { type: String, default: '' },
        status: {
            type: String,
            enum: ['submitted', 'approved', 'rejected'],
            default: 'submitted'
        },
        reason: { type: String, default: '' },
        reviewedAt: { type: Date },
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' }
    }],
    reviewedAt: { type: Date },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' },
    isOnline: {
        type: Boolean,
        default: false
    },
    vehicle: {
        color: {
            type: String,
            required: true,
            minlength: [3, 'Color must be at least 3 characters long']
        },
        plate: {
            type: String,
            required: true,
            minlength: [3, 'Plate must be at least 3 characters long']
        },
        capacity: {
            type: Number,
            required: true,
            min: [1, 'Capacity must be at least 1']
        },
        vehicleType: {
            type: String,
            required: true,
            enum: ['car', 'motorcycle', 'auto']
        },

    }, location: {
        ltd: {
            type: Number,
        },
        lng: {
            type: Number,
        }
    }
})

captainSchema.methods.generateAuthToken = function () {
    const token = jwt.sign({ _id: this._id }, process.env.JWT_SECRET, { expiresIn: '24h' });
    return token;
}

captainSchema.methods.comparePassword = async function (password) {
    return await bcrypt.compare(password, this.password);
}

captainSchema.statics.hashPassword = async function (password) {
    return await bcrypt.hash(password, 10);
}

const captainModel = mongoose.model('captain', captainSchema);

module.exports = captainModel;