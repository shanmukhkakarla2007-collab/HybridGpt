
const mongoose = require("mongoose");

const documentchunkschema = new mongoose.Schema({
    document: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "documents",
        required: true,
        index: true
    },

    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "users",
        required: true,
        index: true
    },

    chunkindex: {
        type: Number,
        required: true
    },

    content: {
        type: String,
        required: true
    },

    page: {
        type: Number,
        default: null
    },

    startchar: {
        type: Number,
        default: 0
    },

    endchar: {
        type: Number,
        default: 0
    },

    createdat: {
        type: Date,
        default: Date.now
    },
    embedding: {
        type: [Number],
        default: []
    }
});

documentchunkschema.index(
    { document: 1, chunkindex: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "documentchunks",
    documentchunkschema
);
