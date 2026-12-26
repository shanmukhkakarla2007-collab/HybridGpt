if (process.env.NODE_ENV !== "production") {
    require('dotenv').config();
}
const express = require("express");
const app = express();
const port = 8000;
const mongoose = require("mongoose");
const threads = require("./models/threads.js");
const users = require("./models/users.js");
const Document = require("./models/documents.js");
const gptmodel = require("./utils/gptmodel.js");
const cors = require("cors");
const { token } = require("./token.js");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcrypt");
const Joi = require("joi");
const {logincheck,signupvalidation,loginvalidation,chatvalidation} = require("./middlewares.js");
const expresserror = require("./expresserror.js");
const wrapasync = require("./wrapasync.js");
const multer = require("multer");
const upload = multer({storage: multer.memoryStorage()});
const documentUpload = require("./documentupload.js");
const path = require("path");
const DocumentChunk = require("./models/documentchunks");
const extractDocument = require("./utils/documentextractor");
const { createDocumentChunks } = require("./utils/documentchunker");
const { generateEmbeddings } = require("./utils/embedding");
const semanticSearch = require("./utils/semanticsearch");
const generateRAGContext = require("./utils/rag");



app.use(cookieParser());
app.use(express.json());
app.use(cors({
    origin: true,
    credentials: true
}));


async function connect() {
    await mongoose.connect(process.env.MONGODB_URL);
}
app.listen(port, () => {
    console.log(`Server is running at ${port}`);
    connect()
        .then(() => {
            console.log("Databse is connect succesfully")
        })
        .catch((err) => {
            console.log("Database connection is unsuccessfull", err);
        })
})



app.get("/api/threads", logincheck, wrapasync(async (req, res) => {
    const allthreads = await threads.find({ user: req.user.id }).sort({ updatedat: -1 });
    res.json({ allthreads, user: req.user });
}))
app.get("/api/threads/search",logincheck,wrapasync(async (req, res) => {

        const query = req.query.q?.trim();

        if (!query) {
            return res.json({ results: [] });
        }

        if (query.length > 100) {
            return res.status(400).json({
                message: "Search query is too long"
            });
        }

        // Escape special regex characters supplied by the user
        const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const searchRegex = new RegExp(escapedQuery, "i");

        const conversations = await threads.find({
            user: req.user.id,
            $or: [
                { title: searchRegex },
                { "messages.content": searchRegex }
            ]
        })
        .select("threadid title ispinned updatedat messages")
        .sort({ updatedat: -1 })
        .limit(30)
        .lean();

        const results = conversations.map((conversation) => {
            const titleMatch = searchRegex.test(conversation.title || "");

            const matchingMessage = conversation.messages?.find((message) => searchRegex.test(message.content || ""));

            const matchedText = titleMatch
                ? conversation.title
                : matchingMessage?.content || "";

            return {
                threadid: conversation.threadid,
                title: conversation.title,
                ispinned: conversation.ispinned,
                updatedat: conversation.updatedat,
                matchedIn: titleMatch ? "title" : "message",
                snippet: matchedText.length > 160
                    ? `${matchedText.slice(0, 160)}...`
                    : matchedText
            };
        });

        res.json({ results });
    })
);
app.get("/api/threads/:threadid", logincheck, wrapasync(async (req, res, next) => {
    const { threadid } = req.params;
    const thread = await threads.findOne({ threadid, user: req.user.id });
    if (!thread) {
        return next(new expresserror("Thread not found", 404));
    }
    res.json(thread.messages);
}))
app.delete("/api/threads/:threadid", logincheck, wrapasync(async (req, res, next) => {
    const { threadid } = req.params;
    const deletedthread = await threads.findOneAndDelete({ threadid: threadid, user: req.user.id });
    if (!deletedthread) {
        return next(new expresserror("Thread not found", 404));
    }
    res.json(deletedthread);
}))
app.post("/api/chat/stream",logincheck,chatvalidation,wrapasync(async (req, res) => {

        const {
            message,
            threadid,
            documentIds = []
        } = req.body;

        let ragContext = "";
        let sources = [];

        // 1. Validate document IDs.
        if (!Array.isArray(documentIds)) {
            return res.status(400).json({
                success: false,
                message: "documentIds must be an array."
            });
        }

        const uniqueIds = [...new Set(documentIds.map(String))];

        if (uniqueIds.length > 10) {
            return res.status(400).json({
                success: false,
                message: "You can select a maximum of 10 documents."
            });
        }

        if (!uniqueIds.every(id => mongoose.isValidObjectId(id))) {
            return res.status(400).json({
                success: false,
                message: "Invalid document ID."
            });
        }

        // 2. Find existing conversation.
        let thread = await threads.findOne({
            threadid,
            user: req.user.id
        });

        if (!thread) {
            thread = new threads({
                threadid,
                title: message,
                messages: [],
                user: req.user.id
            });
        }

        // 3. Validate document ownership and processing status.
        const selectedDocuments = await Document.find({
            _id: { $in: uniqueIds },
            user: req.user.id,
            status: "completed"
        }).select("_id");

        if (selectedDocuments.length !== uniqueIds.length) {
            return res.status(403).json({
                success: false,
                message: "One or more documents are unavailable or not processed."
            });
        }

        // 4. Persist selected documents in the conversation.
        thread.selectedDocuments = selectedDocuments.map(
            doc => doc._id
        );

        // 5. Retrieve context from selected documents.
        if (uniqueIds.length > 0) {

            const ragResult = await generateRAGContext(
                message,
                req.user.id,
                uniqueIds
            );

            ragContext = ragResult.context;
            sources = ragResult.sources;

            if (!ragContext) {
                return res.status(404).json({
                    success: false,
                    message: "No relevant content found in the selected documents."
                });
            }
        }

        // 6. Save user's message.
        thread.messages.push({
            role: "user",
            content: message
        });

        // 7. Prepare conversation history.
        const messages = thread.messages.map(chat => ({
            role: chat.role,
            content: chat.content
        }));

        // 8. Add RAG context when documents are selected.
        if (ragContext) {

            messages.unshift({
                role: "system",
                content: `You are SigmaGPT, an intelligent AI assistant.

Answer the user's question using the provided document context.

Instructions:
1. Prioritize information from the supplied documents.
2. Do not invent facts or claim something is in a document when it is not.
3. If the answer is not available in the context, clearly say so.
4. Explain the answer in simple and understandable language.
5. Mention page numbers when available.
6. You may use conversation history to understand the user's question, but base document-specific claims on the supplied context.

DOCUMENT CONTEXT:

${ragContext}`
            });
        }

        // 9. Create AbortController.
        const controller = new AbortController();

        let completed = false;
        let assistantResponse = "";

        res.on("close", () => {
            if (!completed) {
                controller.abort();
            }
        });

        // 10. Configure SSE headers.
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");

        res.flushHeaders?.();

        const sendEvent = (data) => {
            if (!res.destroyed && !res.writableEnded) {
                res.write(`data: ${JSON.stringify(data)}\n\n`);
            }
        };

        try {

            // 11. Stream AI response.
            for await (const chunk of gptmodel.stream(
                messages,
                controller.signal
            )) {

                assistantResponse += chunk;

                sendEvent({
                    type: "delta",
                    content: chunk
                });
            }

            completed = true;

            // 12. Save assistant response.
            if (assistantResponse) {
                thread.messages.push({
                    role: "assistant",
                    content: assistantResponse
                });
            }

            thread.updatedat = new Date();

            await thread.save();

            // 13. Send source information.
            if (sources.length > 0) {
                sendEvent({
                    type: "sources",
                    sources
                });
            }

            sendEvent({
                type: "done"
            });

            res.end();

        } catch (error) {

            // Save partial response if generation was interrupted.
            if (assistantResponse) {
                thread.messages.push({
                    role: "assistant",
                    content: assistantResponse
                });
            }

            thread.updatedat = new Date();

            await thread.save();

            if (error.name !== "AbortError") {

                console.error("Streaming error:", error);

                sendEvent({
                    type: "error",
                    message: "AI response generation failed"
                });
            }

            completed = true;

            if (!res.destroyed && !res.writableEnded) {
                res.end();
            }
        }
    })
);
app.post("/api/chat", logincheck, chatvalidation, wrapasync(async (req, res, next) => {
    const { message, threadid } = req.body;
    let findthread = await threads.findOne({ threadid: threadid, user: req.user.id });
    if (!findthread) {
        const thread = new threads({
            threadid: threadid,
            title: message,
            messages: [
                {
                    role: "user",
                    content: message
                }
            ],
            user: req.user.id
        });
        findthread = thread;
    }
    else {
        findthread.messages.push(
            {
                role: "user",
                content: message
            },
        );
    }
    const gptmodelresponse = await gptmodel(findthread.messages);
    findthread.messages.push(
        {
            role: "assistant",
            content: gptmodelresponse
        }
    );
    findthread.updatedat = Date.now();
    await findthread.save();
    res.json({ gptmodelresponse, findthread });
}))
app.put("/api/threads/:threadid/unpin", logincheck, wrapasync(async (req, res, next) => {
    const { threadid } = req.params;
    const updatedhread = await threads.findOneAndUpdate({ threadid: threadid, user: req.user.id }, { ispinned: false }, { new: true });
    if (!updatedhread) {
        return next(new expresserror("Thread not found", 404));
    }
    res.json(updatedhread);
}))
app.put("/api/threads/:threadid/pin", logincheck, async (req, res, next) => {
    console.log("pin route is hitted");
    const { threadid } = req.params;
    const updatedhread = await threads.findOneAndUpdate({ threadid: threadid, user: req.user.id }, { ispinned: true }, { new: true });
    if (!updatedhread) {
        return next(new expresserror("Thread not found", 404));
    }
    res.json(updatedhread);
})
app.put("/api/threads/:threadid/rename",logincheck,wrapasync(async (req, res) => {
        const { title } = req.body;
        const { threadid } = req.params;

        // Validate title
        if (!title || !title.trim()) {
            return res.status(400).json({
                message: "Conversation name cannot be empty"
            });
        }

        if (title.trim().length > 100) {
            return res.status(400).json({
                message: "Title cannot exceed 100 characters"
            });
        }

        // Find using threadid instead of _id
        const conversation = await threads.findOneAndUpdate(
            {
                threadid: threadid,
                user: req.user.id
            },
            {
                $set: {
                    title: title.trim()
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

        if (!conversation) {
            return res.status(404).json({
                message: "Conversation not found"
            });
        }

        res.status(200).json({
            message: "Conversation renamed successfully",
            conversation
        });
    })
);
app.post("/api/signup", signupvalidation, wrapasync(async (req, res, next) => {
    const { username, email, password } = req.body;
    const finduser = await users.findOne({ $or: [{ username: username }, { email: email }] });
    if (finduser) {
        return next(new expresserror("user already exists", 409));
    }
    const hashedpassword = await bcrypt.hash(
        password,
        10
    );
    const newuser = new users({
        username: username,
        email: email,
        password: hashedpassword
    });
    await newuser.save();
    res.cookie("token", token(newuser._id, newuser.username), {
        httpOnly: true,
        secure: true,
        sameSite: "none"
    });
    res.json("signup successfull");
}));
app.post("/api/login", loginvalidation, wrapasync(async (req, res, next) => {
    const { username, password } = req.body;
    const finduser = await users.findOne({ username: username });
    if (!finduser) {
        return next(new expresserror("you should signup first", 404));
    }
    const comparepassword = await bcrypt.compare(password, finduser.password);
    if (!comparepassword) {
        return next(new expresserror("invalid username or password", 401));
    }
    res.cookie("token", token(finduser._id, finduser.username), {
        httpOnly: true,
        secure: true,
        sameSite: "none"
    });
    res.json("login successfull");
}))
app.get('/api/logout', logincheck, (req, res) => {
    res.clearCookie("token", {
        httpOnly: true,
        secure: true,
        sameSite: "none"
    });
    res.json("logout successfull");
})
app.get("/api/logincheck", logincheck, (req, res) => {
    res.json({
        user: req.user,
        islogged: true
    })
})
app.post("/api/transcribe", logincheck, upload.single("audio"), wrapasync(async (req, res, next) => {
    if (!req.file) {
        return next(new expresserror("Audio file is required", 400));
    }

    const formData = new FormData();
    formData.append(
        "file",
        new Blob([req.file.buffer], {
            type: req.file.mimetype
        }),
        "audio.webm"
    );
    formData.append(
        "model",
        "gpt-4o-mini-transcribe"
    );
    const options = {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: formData
    }

    const response = await fetch("https://api.openai.com/v1/audio/transcriptions", options);
    const data = await response.json();
    if (!response.ok) {
        return next(
            new expresserror(
                data.error?.message ||
                "Transcription failed",
                response.status
            )
        );
    }
    res.json({ text: data.text });

}))
app.put("/api/threads/:threadid/edit", logincheck, wrapasync(async (req, res, next) => {
    const { index } = req.body;
    const { threadid } = req.params;
    console.log(threadid);
    if (index === undefined || index === null) {
        return next(new expresserror("Index is required", 400));
    }
    const thread = await threads.findOne({ threadid: threadid, user: req.user.id });
    if (!thread) {
        return next(new expresserror("Thread not found", 404));
    }
    thread.messages = thread.messages.filter((chat, idx) => {
        return idx < index;
    });
    await thread.save();
    res.json(thread);
}))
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
app.post("/api/documents/upload",logincheck,handleDocumentUpload,wrapasync(async (req, res) => {

        if (!req.file) {
            return res.status(400).json({success: false,message: "Please select a document."});
        }

        if (!validateFileContent(req.file)) {
            return res.status(400).json({success: false,message: "Invalid or corrupted document."});
        }

        let fileid = null;

        try {

            // 1. Upload original file to GridFS
            fileid = await uploadToGridFS(req.file,req.user.id);

            // 2. Save document metadata
            const document = new Document({
                user: req.user.id,
                originalname: req.file.originalname,
                filename: req.file.originalname,
                mimetype: req.file.mimetype,
                size: req.file.size,
                fileid: fileid,
                status: "uploaded"
            });

            await document.save();

            // 3. Send success response
            return res.status(201).json({
                success: true,
                message: "Document uploaded successfully.",

                document: {
                    id: document._id,
                    filename: document.originalname,
                    mimetype: document.mimetype,
                    size: document.size,
                    status: document.status,
                    createdat: document.createdat
                }
            });

        } catch (error) {

            console.error("Document upload error:", error);

            // Remove GridFS file if metadata saving failed
            if (fileid) {
                try {
                    const bucket = new mongoose.mongo.GridFSBucket(
                        mongoose.connection.db,
                        {
                            bucketName: "ragfiles"
                        }
                    );

                    await bucket.delete(fileid);

                } catch (deleteError) {
                    console.error(
                        "GridFS cleanup error:",
                        deleteError
                    );
                }
            }

            throw error;
        }
    })
);
function downloadFromGridFS(fileid) {
    return new Promise((resolve, reject) => {

        const bucket = new mongoose.mongo.GridFSBucket(
            mongoose.connection.db,
            {
                bucketName: "ragfiles"
            }
        );

        const chunks = [];

        const downloadStream = bucket.openDownloadStream(fileid);

        downloadStream.on("data", (chunk) => {
            chunks.push(chunk);
        });

        downloadStream.on("error", reject);

        downloadStream.on("end", () => {
            resolve(Buffer.concat(chunks));
        });
    });
}
app.post("/api/documents/:documentId/process",logincheck,wrapasync(async (req, res) => {

        const { documentId } = req.params;

        if (!mongoose.isValidObjectId(documentId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid document ID."
            });
        }

        // 1. Find document belonging to logged-in user.
        const document = await Document.findOne({
            _id: documentId,
            user: req.user.id
        });

        if (!document) {
            return res.status(404).json({
                success: false,
                message: "Document not found."
            });
        }

        if (document.status === "processing") {
            return res.status(409).json({
                success: false,
                message: "Document is already being processed."
            });
        }

        document.status = "processing";
        await document.save();

        try {

            // 2. Download original file from GridFS.
            const fileBuffer = await downloadFromGridFS(
                document.fileid
            );

            // 3. Extract text from the document.
            const extracted = await extractDocument(
                fileBuffer,
                document.originalname
            );

            if (!extracted.text || !extracted.text.trim()) {
                throw new Error(
                    "No readable text found in this document."
                );
            }

            // 4. Divide extracted text into overlapping chunks.
            const chunks = createDocumentChunks(
                extracted.text,
                1000,
                150
            );

            if (chunks.length === 0) {
                throw new Error(
                    "Could not create text chunks from this document."
                );
            }

            // 5. Generate embeddings and prepare chunk documents.
            const chunkDocuments = [];

            const batchSize = 100;

            for (
                let i = 0;
                i < chunks.length;
                i += batchSize
            ) {

                const batch = chunks.slice(
                    i,
                    i + batchSize
                );

                // Extract text from current batch.
                const texts = batch.map(
                    chunk => chunk.content
                );

                // Generate embeddings using OpenAI.
                const embeddings = await generateEmbeddings(texts);

                // Associate every embedding with its original chunk.
                batch.forEach((chunk, index) => {

                    chunkDocuments.push({
                        document: document._id,
                        user: req.user.id,
                        chunkindex: i + index,
                        content: chunk.content,
                        page: chunk.page,
                        startchar: chunk.startchar,
                        endchar: chunk.endchar,
                        embedding: embeddings[index]
                    });

                });
            }

            // 6. Delete old chunks only after embeddings are generated.
            await DocumentChunk.deleteMany({
                document: document._id,
                user: req.user.id
            });

            // 7. Save chunks along with their embeddings.
            await DocumentChunk.insertMany(chunkDocuments);

            // 8. Update document status.
            document.status = "completed";
            document.totalchunks = chunks.length;
            document.totalpages = extracted.totalpages;
            document.processedat = new Date();

            await document.save();

            return res.status(200).json({
                success: true,
                message: "Document processed and embeddings generated successfully.",

                document: {
                    id: document._id,
                    filename: document.originalname,
                    status: document.status,
                    totalpages: document.totalpages,
                    totalchunks: document.totalchunks
                }
            });

        } catch (error) {

            console.error("Document processing error:", error);

            document.status = "failed";
            await document.save();

            return res.status(500).json({
                success: false,
                message: error.message ||
                    "Document processing failed."
            });
        }

    })
);
app.post("/api/documents/search",logincheck,wrapasync(async (req, res) => {

        const { question, documentId } = req.body;

        // Validate the question.
        if (
            !question ||
            typeof question !== "string" ||
            !question.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid question."
            });
        }

        if (question.length > 2000) {
            return res.status(400).json({
                success: false,
                message: "Question is too long."
            });
        }

        // Search only the logged-in user's documents.
        const results = await semanticSearch(
            question.trim(),
            req.user.id,
            documentId || null
        );

        return res.status(200).json({
            success: true,
            message: "Semantic search completed successfully.",
            results: results
        });

    })
);
app.post("/api/chat/rag",logincheck,wrapasync(async (req, res) => {

        const { question, documentId } = req.body;

        if (
            typeof question !== "string" ||
            !question.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid question."
            });
        }

        if (question.length > 2000) {
            return res.status(400).json({
                success: false,
                message: "Question is too long."
            });
        }

        // 1. Retrieve relevant document context.
        const { context, sources } = await generateRAGContext(
            question.trim(),
            req.user.id,
            documentId || null
        );

        if (!context) {
            return res.status(404).json({
                success: false,
                message: "No relevant document content was found. Please upload and process a document first."
            });
        }

        // 2. Prepare messages for GPT.
        const messages = [
            {
                role: "system",
                content: `You are SigmaGPT, an AI assistant that answers questions using uploaded documents.

Use the following document context to answer the user's question.

Rules:
1. Answer using the provided document context.
2. Do not invent facts that are not present in the context.
3. If the answer is not available in the context, clearly say so.
4. Explain answers in simple and understandable language.
5. Mention page numbers when available.

DOCUMENT CONTEXT:
${context}`
            },
            {
                role: "user",
                content: question.trim()
            }
        ];

        // 3. Generate GPT response.
        const answer = await gptmodel.generateResponse(messages);

        return res.status(200).json({
            success: true,
            answer,
            sources
        });

    })
);
app.get("/api/documents",logincheck,wrapasync(async (req, res) => {

        const allDocuments = await Document.find({
            user: req.user.id
        })
        .select("_id originalname mimetype size status totalchunks totalpages createdat")
        .sort({ createdat: -1 })
        .lean();

        res.json({
            success: true,
            documents: allDocuments.map(doc => ({
                id: doc._id,
                filename: doc.originalname,
                mimetype: doc.mimetype,
                size: doc.size,
                status: doc.status,
                totalchunks: doc.totalchunks,
                totalpages: doc.totalpages,
                createdat: doc.createdat
            }))
        });
    })
);
app.put("/api/threads/:threadid/documents",logincheck,wrapasync(async (req, res, next) => {

        const { threadid } = req.params;
        const { documentIds } = req.body;

        if (!Array.isArray(documentIds)) {
            return res.status(400).json({
                message: "documentIds must be an array."
            });
        }

        if (documentIds.length > 10) {
            return res.status(400).json({
                message: "You can select a maximum of 10 documents."
            });
        }

        const uniqueIds = [...new Set(documentIds.map(String))];

        if (!uniqueIds.every(id => mongoose.isValidObjectId(id))) {
            return res.status(400).json({
                message: "Invalid document ID."
            });
        }

        const ownedDocuments = await Document.find({
            _id: { $in: uniqueIds },
            user: req.user.id,
            status: "completed"
        }).select("_id");

        if (ownedDocuments.length !== uniqueIds.length) {
            return res.status(403).json({
                message: "One or more documents are unavailable or not processed."
            });
        }

        let thread = await threads.findOne({
            threadid,
            user: req.user.id
        });

        if (!thread) {
            return res.status(404).json({
                message: "Conversation not found."
            });
        }

        thread.selectedDocuments = ownedDocuments.map(doc => doc._id);

        await thread.save();

        res.json({
            success: true,
            selectedDocuments: thread.selectedDocuments
        });
    })
);
app.get("/api/threads/:threadid/context",logincheck,wrapasync(async (req, res) => {

        const thread = await threads.findOne({
            threadid: req.params.threadid,
            user: req.user.id
        }).populate({
            path: "selectedDocuments",
            select: "originalname mimetype size status totalchunks totalpages"
        });

        if (!thread) {
            return res.status(404).json({
                message: "Conversation not found."
            });
        }

        res.json({
            selectedDocuments: thread.selectedDocuments.map(doc => ({
                id: doc._id,
                filename: doc.originalname,
                mimetype: doc.mimetype,
                size: doc.size,
                status: doc.status,
                totalchunks: doc.totalchunks,
                totalpages: doc.totalpages
            }))
        });
    })
);









app.use((req, res, next) => {
    return next(new expresserror("Invalid request", 404));
})

app.use((err, req, res, next) => {
    const { status = 500, message = "Something went wrong" } = err;
    res.status(status).json(message);
})
