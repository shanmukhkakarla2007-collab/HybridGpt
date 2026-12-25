
async function generateEmbeddings(texts) {
    if (!Array.isArray(texts) || texts.length === 0) {
        return [];
    }

    const response = await fetch(
        "https://api.openai.com/v1/embeddings",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: JSON.stringify({
                model: "text-embedding-3-small",
                input: texts,
                encoding_format: "float"
            })
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.error?.message || "Failed to generate embeddings."
        );
    }

    // Match each embedding to its original input position.
    return data.data
        .sort((a, b) => a.index - b.index)
        .map(item => item.embedding);
}

module.exports = { generateEmbeddings };
