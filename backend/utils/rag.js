
const semanticSearch = require("./semanticsearch");

async function generateRAGContext(question, userId, documentId = null) {

    // Retrieve relevant document chunks.
    const results = await semanticSearch(
        question,
        userId,
        documentId
    );

    if (!results || results.length === 0) {
        return {
            context: "",
            sources: []
        };
    }

    // Build context from retrieved chunks.
    const context = results.map((chunk, index) => {
        return `
Source ${index + 1}:
Document ID: ${chunk.document}
Page: ${chunk.page ?? "Unknown"}
Content:
${chunk.content}
`;
    }).join("\n");

    // Keep source information for the frontend.
    const sources = results.map(chunk => ({
        document: chunk.document,
        chunk: chunk._id,
        page: chunk.page,
        score: chunk.score
    }));

    return {
        context,
        sources
    };
}

module.exports = generateRAGContext;
