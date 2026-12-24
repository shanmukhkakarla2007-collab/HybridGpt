const jwt = require("jsonwebtoken");
const { signupSchema,loginSchema,chatSchema } = require("./joi");
const expresserror=require("./expresserror");
const multer = require("multer");
const path = require("path");

function logincheck(req, res, next) {
    const tokenvalue = req.cookies.token;
    if (!tokenvalue) {
        return next(new expresserror("please login first",401))
    }
    try {
        const decoded = jwt.verify(
            tokenvalue,
            process.env.JWT_SECRET
        );
        req.user = decoded;
        next();
    } catch (error) {
        return next(new expresserror("invalid or expired token",401));
    }
}
function signupvalidation(req, res, next) {
    const { error } = signupSchema.validate(req.body);
    if (error) {
        return next(new expresserror(error.details[0].message,400));
    }
    next();
}
function loginvalidation(req, res, next) {
    const { error } = loginSchema.validate(req.body);

    if (error) {
        return next(new expresserror(error.details[0].message,400));
    }
    next();
}
function chatvalidation(req, res, next) {
     const { error } = chatSchema.validate(req.body);

    if (error) {
        return next(new expresserror(error.details[0].message,400));
    }
    next();
}


const allowedTypes = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".docx":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

const storage = multer.memoryStorage();

const documentupload = multer({
    storage,

    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB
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
                new Error("Invalid file type. Please upload a valid document.")
            );
        }

        callback(null, true);
    }
});

module.exports = { logincheck, signupvalidation, loginvalidation, chatvalidation,documentupload}

