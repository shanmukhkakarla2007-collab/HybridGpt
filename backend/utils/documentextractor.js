
const pdf = require("pdf-parse");
const mammoth = require("mammoth");
const path = require("path");

async function extractDocument(buffer, filename) {
    const extension = path.extname(filename).toLowerCase();

    // PDF extraction with page markers
    if (extension === ".pdf") {
        let pageNumber = 0;

        const result = await pdf(buffer, {
            pagerender: async (pageData) => {
                pageNumber++;

                const textContent = await pageData.getTextContent();

                let pageText = "";
                let lastY = null;

                for (const item of textContent.items) {
                    if (!item.str) continue;

                    if (lastY !== null && lastY !== item.transform[5]) {
                        pageText += "\n";
                    } else if (pageText.length > 0) {
                        pageText += " ";
                    }

                    pageText += item.str;
                    lastY = item.transform[5];
                }

                return `\n[[PAGE_${pageNumber}]]\n${pageText}`;
            }
        });

        return {
            text: result.text,
            totalpages: result.numpages
        };
    }

    // DOCX extraction
    if (extension === ".docx") {
        const result = await mammoth.extractRawText({
            buffer
        });

        return {
            text: result.value,
            totalpages: 0
        };
    }

    // TXT extraction
    if (extension === ".txt") {
        const text = new TextDecoder("utf-8", {
            fatal: true
        }).decode(buffer);

        return {
            text,
            totalpages: 0
        };
    }

    throw new Error("Unsupported document format.");
}

module.exports = extractDocument;
