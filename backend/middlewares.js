const jwt = require("jsonwebtoken");
const { signupSchema,loginSchema,chatSchema } = require("./joi");
const expresserror=require("./expresserror");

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
function uploadToGridFS(file, userId) {
    return new Promise((resolve, reject) => {

        if (!mongoose.connection.db) {
            return reject(
                new Error("MongoDB connection is not ready.")
            );
        }

        const bucket = new mongoose.mongo.GridFSBucket(
            mongoose.connection.db,
            {
                bucketName: "ragfiles"
            }
        );

        const uploadStream = bucket.openUploadStream(
            file.originalname,
            {
                contentType: file.mimetype,
                metadata: {
                    userId: userId.toString(),
                    originalname: file.originalname
                }
            }
        );

        uploadStream.once("finish", () => {
            resolve(uploadStream.id);
        });

        uploadStream.once("error", reject);

        uploadStream.end(file.buffer);
    });
}
function validateFileContent(file) {
    const extension = path.extname(
        file.originalname
    ).toLowerCase();

    const buffer = file.buffer;

    if (extension === ".pdf") {
        return buffer.subarray(0, 5).toString() === "%PDF-";
    }

    if (extension === ".docx") {
        return (
            buffer.length >= 4 &&
            buffer[0] === 0x50 &&
            buffer[1] === 0x4b &&
            buffer[2] === 0x03 &&
            buffer[3] === 0x04
        );
    }

    if (extension === ".txt") {
        return !buffer.includes(0);
    }

    return false;
}
function handleDocumentUpload(req, res, next) {
    documentUpload.single("document")(
        req,
        res,
        (error) => {

            if (error) {
                return res.status(400).json({
                    success: false,
                    message: error.message
                });
            }

            next();
        }
    );
}

module.exports = { logincheck, signupvalidation, loginvalidation, chatvalidation,uploadToGridFS,validateFileContent,handleDocumentUpload}

