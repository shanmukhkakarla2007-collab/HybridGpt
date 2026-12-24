
const mongoose = require("mongoose");

const documentschema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "users",
        required: true,
        index: true
    },

    originalname: {
        type: String,
        required: true
    },

    filename: {
        type: String,
        required: true
    },

    mimetype: {
        type: String,
        required: true
    },

    size: {
        type: Number,
        required: true
    },

    fileid: {
        type: mongoose.Schema.Types.ObjectId,
        required: true
    },

    status: {
        type: String,
        enum: ["uploaded", "processing", "completed", "failed"],
        default: "uploaded"
    },

    totalchunks: {
        type: Number,
        default: 0
    },

    createdat: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model(
    "documents",
    documentschema
);
