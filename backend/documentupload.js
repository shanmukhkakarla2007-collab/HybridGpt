
const multer = require("multer");
const path = require("path");

const allowedTypes = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".docx":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

const documentUpload = multer({
    storage: multer.memoryStorage(),

    limits: {
        fileSize: 10 * 1024 * 1024,
        files: 1
    },

    fileFilter: (req, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();

        const expectedMimeType = allowedTypes[extension];

        if (!expectedMimeType) {
            return callback(
                new Error("Only PDF, TXT and DOCX files are allowed.")
            );
        }

        if (file.mimetype !== expectedMimeType) {
            return callback(
                new Error("Invalid document MIME type.")
            );
        }

        callback(null, true);
    }
});

module.exports = documentUpload;
