const expresserror=require("../expresserror");

// const gptmodel = async (messages) => {
//    const options = {
//       method: "POST",
//       headers: {
//          "Content-Type": "application/json",
//          "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
//       },
//       body: JSON.stringify({
//          model: "gpt-4o-mini",
//          messages:messages
//       })
//    };

//    try {
//       const response = await fetch("https://api.openai.com/v1/chat/completions",options);
//       const data = await response.json();
//       return data.choices[0].message.content;
//    } catch (err) {
//       throw err;
//    }
// }

// module.exports = gptmodel;

const streamGPT = async function* (messages, signal) {
    const response = await fetch(
        "https://api.openai.com/v1/chat/completions",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: JSON.stringify({
                model: "gpt-4o-mini",
                messages,
                stream: true
            }),
            signal
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.error?.message || "OpenAI streaming request failed"
        );
    }
    if (!response.body) {
        throw new Error("Response stream is unavailable");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    let buffer = "";

    try {
        while (true) {
            const { value, done } = await reader.read();

            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
                const trimmedLine = line.trim();

                if (!trimmedLine.startsWith("data:")) continue;

                const data = trimmedLine.slice(5).trim();

                if (data === "[DONE]") return;

                try {
                    const parsed = JSON.parse(data);
                    const content = parsed.choices?.[0]?.delta?.content;

                    if (content) {
                        yield content;
                    }
                } catch (error) {
                    // Ignore incomplete or invalid SSE data lines.
                }
            }
        }

        // Process any remaining buffered data.
        const finalLine = buffer.trim();

        if (finalLine.startsWith("data:")) {
            const data = finalLine.slice(5).trim();

            if (data && data !== "[DONE]") {
                const parsed = JSON.parse(data);
                const content = parsed.choices?.[0]?.delta?.content;

                if (content) yield content;
            }
        }
    } finally {
        reader.releaseLock();
    }
};

// Keep your existing non-streaming function available.

const gptmodel = async (messages) => {
    const response = await fetch(
        "https://api.openai.com/v1/chat/completions",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: JSON.stringify({
                model: "gpt-4o-mini",
                messages
            })
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.error?.message || "OpenAI request failed"
        );
    }

    return data.choices?.[0]?.message?.content || "";
};

gptmodel.stream = streamGPT;

module.exports = gptmodel;