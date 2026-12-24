const mongoose = require("mongoose");

const chunkschema = new mongoose.Schema({
    document: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "documents",
        required: true
    },

    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "users",
        required: true
    },

    content: {
        type: String,
        required: true
    },

    embedding: {
        type: [Number],
        required: true
    },

    chunkindex: Number,

    page: Number
});

module.exports = mongoose.model("documentchunks",chunkschema);