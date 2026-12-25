
const mongoose = require("mongoose");
const DocumentChunk = require("../models/documentchunks");
const { generateEmbeddings } = require("./embedding");

async function semanticSearch(question, userId, documentId = null) {

    // 1. Convert the user's question into an embedding.
    const embeddings = await generateEmbeddings([question]);

    const queryVector = embeddings[0];

    if (!queryVector || queryVector.length !== 1536) {
        throw new Error("Invalid question embedding.");
    }

    // 2. Build filters to restrict results to this user.
    const filter = {
        user: new mongoose.Types.ObjectId(userId)
    };

    // Optionally restrict search to one particular document.
    if (documentId) {

        if (!mongoose.isValidObjectId(documentId)) {
            throw new Error("Invalid document ID.");
        }

        filter.document = new mongoose.Types.ObjectId(documentId);
    }

    // 3. Search for semantically similar chunks.
    const results = await DocumentChunk.aggregate([
        {
            $vectorSearch: {
                index: "document_vector_index",
                path: "embedding",
                queryVector: queryVector,
                numCandidates: 100,
                limit: 5,
                filter: filter
            }
        },
        {
            $project: {
                _id: 1,
                document: 1,
                content: 1,
                chunkindex: 1,
                page: 1,
                score: {
                    $meta: "vectorSearchScore"
                }
            }
        }
    ]);

    return results;
}

module.exports = semanticSearch;
