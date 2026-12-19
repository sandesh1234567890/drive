const captainModel = require('../models/captain.model');

const DOCUMENT_KINDS = ['licence', 'insurance', 'permit', 'puc', 'rc', 'aadhaar', 'selfie'];

/** Accepts a small inline image (data URI) or a normal URL. */
function normalizeFileUrl(raw) {
    const value = String(raw || '');
    if (!value) return { ok: true, value: '' };
    if (value.startsWith('data:image/')) {
        if (!/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) {
            return { ok: false, message: 'Image must be PNG, JPEG or WebP' };
        }
        if (value.length > 4_000_000) {
            return { ok: false, message: 'Image is too large (max about 3 MB)' };
        }
        return { ok: true, value };
    }
    if (value.startsWith('data:application/pdf')) {
        if (!/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(value)) {
            return { ok: false, message: 'Invalid PDF upload' };
        }
        if (value.length > 6_000_000) {
            return { ok: false, message: 'PDF is too large (max about 4 MB)' };
        }
        return { ok: true, value };
    }
    return { ok: true, value: value.slice(0, 500) };
}

/** GET /captain/documents - approval status + submitted documents. */
module.exports.getMyDocuments = async (req, res) => {
    try {
        const captain = await captainModel
            .findById(req.captain._id)
            .select('approvalStatus rejectionReason documents reviewedAt');
        if (!captain) return res.status(404).json({ message: 'Captain not found' });
        return res.status(200).json({
            approvalStatus: captain.approvalStatus,
            rejectionReason: captain.rejectionReason,
            documents: captain.documents,
            reviewedAt: captain.reviewedAt,
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

/**
 * POST /captain/documents
 * Body: { documents: [{ kind, number?, expiry?, fileUrl? }] }
 * Replaces documents of the same kind, moves the captain to "submitted".
 */
module.exports.submitDocuments = async (req, res) => {
    try {
        const { documents } = req.body;
        if (!Array.isArray(documents) || documents.length === 0) {
            return res.status(400).json({ message: 'Send at least one document' });
        }

        const cleaned = [];
        for (const doc of documents) {
            if (!doc || !DOCUMENT_KINDS.includes(doc.kind)) {
                return res.status(400).json({ message: `Document type must be one of: ${DOCUMENT_KINDS.join(', ')}` });
            }
            let expiry = null;
            if (doc.expiry) {
                expiry = new Date(doc.expiry);
                if (isNaN(expiry.getTime())) return res.status(400).json({ message: 'Invalid expiry date' });
            }
            const file = normalizeFileUrl(doc.fileUrl);
            if (!file.ok) return res.status(400).json({ message: file.message });
            cleaned.push({
                kind: doc.kind,
                number: String(doc.number || '').slice(0, 60),
                expiry,
                fileUrl: file.value,
                status: 'submitted',
            });
        }

        const captain = await captainModel.findById(req.captain._id);
        if (!captain) return res.status(404).json({ message: 'Captain not found' });
        if (captain.approvalStatus === 'suspended') {
            return res.status(403).json({ message: 'Your account is suspended. Contact support.' });
        }

        for (const doc of cleaned) {
            captain.documents = captain.documents.filter((existing) => existing.kind !== doc.kind);
            captain.documents.push(doc);
        }
        captain.approvalStatus = 'submitted';
        captain.rejectionReason = '';
        await captain.save();

        return res.status(200).json({
            message: 'Documents submitted for review',
            approvalStatus: captain.approvalStatus,
            documents: captain.documents,
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};
