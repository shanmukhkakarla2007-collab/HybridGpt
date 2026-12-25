
function cleanText(text) {
    return text
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/\u0000/g, "")
        .trim();
}


// Split text into overlapping chunks
function splitIntoChunks(text, chunkSize = 1000, overlap = 150) {
    const chunks = [];

    let start = 0;

    while (start < text.length) {
        let end = Math.min(start + chunkSize, text.length);

        // Prefer breaking at a word boundary.
        if (end < text.length) {
            const lastSpace = text.lastIndexOf(" ", end);

            if (lastSpace > start + chunkSize * 0.7) {
                end = lastSpace;
            }
        }

        const content = text.slice(start, end).trim();

        if (content) {
            chunks.push({
                content,
                startchar: start,
                endchar: end
            });
        }

        if (end >= text.length) break;

        const nextStart = Math.max(start + 1, end - overlap);

        start = nextStart;
    }

    return chunks;
}


// Preserve PDF page numbers while chunking.
function createDocumentChunks(text, chunkSize = 1000, overlap = 150) {
    const pages = text.split(/\[\[PAGE_(\d+)\]\]/);

    const result = [];

    // PDF output is: text before marker, page number, page text, ...
    if (pages.length > 1) {
        for (let i = 1; i < pages.length; i += 2) {
            const pageNumber = Number(pages[i]);
            const pageText = cleanText(pages[i + 1] || "");

            const chunks = splitIntoChunks(
                pageText,
                chunkSize,
                overlap
            );

            for (const chunk of chunks) {
                result.push({
                    ...chunk,
                    page: pageNumber
                });
            }
        }
    } else {
        // TXT and DOCX have no dependable page numbers.
        const cleaned = cleanText(text);

        const chunks = splitIntoChunks(
            cleaned,
            chunkSize,
            overlap
        );

        for (const chunk of chunks) {
            result.push({
                ...chunk,
                page: null
            });
        }
    }

    return result;
}

module.exports = {
    cleanText,
    splitIntoChunks,
    createDocumentChunks
};
