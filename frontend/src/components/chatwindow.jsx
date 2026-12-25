
import "../components_css/chatwindow.css";
import Chat from "./chat";
import Mycontext from "../mycontext";
import { useContext, useRef, useState } from "react";
import { toast } from "react-toastify";

const API_URL = "https://backend-u54n.onrender.com";

function Chatwindow() {
    const {
        prompt,
        setprompt,
        setreply,
        currentid,
        isnewchat,
        setisnewchat,
        isrecording,
        setisrecording,
        currentchat,
        setcurrnetchat,
        setallthreads,
        setisloading
    } = useContext(Mycontext);

    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const abortControllerRef = useRef(null);

    const [isGenerating, setIsGenerating] = useState(false);
    const fileInputRef = useRef(null);

    const [isUploading, setIsUploading] = useState(false);
    const [uploadedDocument, setUploadedDocument] = useState(null);

    // Read Server-Sent Events from the backend.
    async function readStream(response, onDelta) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let buffer = "";

        function processEvent(event) {
            const dataLines = event
                .split("\n")
                .filter(line => line.startsWith("data:"));

            for (const line of dataLines) {
                const data = line.slice(5).trim();

                if (!data) continue;

                const parsed = JSON.parse(data);

                if (parsed.type === "delta") {
                    onDelta(parsed.content);
                }

                if (parsed.type === "error") {
                    throw new Error(parsed.message);
                }
            }
        }

        try {
            while (true) {
                const { value, done } = await reader.read();

                if (done) break;

                buffer += decoder.decode(value, { stream: true });

                const events = buffer.split("\n\n");
                buffer = events.pop() || "";

                for (const event of events) {
                    processEvent(event);
                }
            }

            // Flush any remaining decoder data.
            buffer += decoder.decode();

            // Process the final event if it does not end with \n\n.
            if (buffer.trim()) {
                processEvent(buffer);
            }
        } finally {
            reader.releaseLock();
        }
    }

    // Refresh the sidebar after a conversation is saved.
    async function refreshThreads() {
        try {
            const response = await fetch(`${API_URL}/api/threads`, {
                method: "GET",
                credentials: "include"
            });

            if (!response.ok) {
                throw new Error("Could not refresh conversations");
            }

            const data = await response.json();

            // Expected backend response: { allthreads: [...] }
            setallthreads(data.allthreads);
        } catch (error) {
            console.error("Thread refresh error:", error);
            toast.error("Could not refresh the conversation list");
        }
    }

    async function uploadDocument(event) {
        const file = event.target.files?.[0];

        if (!file) return;

        const allowedExtensions = [".pdf", ".txt", ".docx"];
        const extension = file.name
            .slice(file.name.lastIndexOf("."))
            .toLowerCase();

        if (!allowedExtensions.includes(extension)) {
            toast.error("Only PDF, TXT and DOCX files are allowed.");
            event.target.value = "";
            return;
        }

        if (file.size > 10 * 1024 * 1024) {
            toast.error("File size must be less than 10 MB.");
            event.target.value = "";
            return;
        }

        const formData = new FormData();
        formData.append("document", file);

        try {
            setIsUploading(true);

            const response = await fetch(
                `${API_URL}/api/documents/upload`,
                {
                    method: "POST",
                    credentials: "include",
                    body: formData
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Document upload failed."
                );
            }

            setUploadedDocument(data.document);

            toast.success("Document uploaded. Extracting text...");

            const processResponse = await fetch(
                `${API_URL}/api/documents/${data.document.id}/process`,
                {
                    method: "POST",
                    credentials: "include"
                }
            );

            const processData = await processResponse.json();

            if (!processResponse.ok) {
                throw new Error(
                    processData.message || "Document processing failed."
                );
            }

            setUploadedDocument(processData.document);

            toast.success(
                `Document processed! ${processData.document.totalchunks} chunks created.`
            );

            console.log("Uploaded document:", data.document);

        } catch (error) {
            console.error("Document upload error:", error);
            toast.error(error.message || "Document upload failed.");
        } finally {
            setIsUploading(false);
            event.target.value = "";
        }
    }

    // Main streaming function.
    async function modelrequest(message, options = {}) {
        const { addUserMessage = true } = options;

        if (!message.trim() || isGenerating) return;

        if (isnewchat) {
            setisnewchat(false);
        }

        if (addUserMessage) {
            setcurrnetchat(prev => [
                ...prev,
                {
                    role: "user",
                    content: message
                }
            ]);
        }

        // Add an empty assistant message for incoming tokens.
        setcurrnetchat(prev => [
            ...prev,
            {
                role: "assistant",
                content: ""
            }
        ]);

        setprompt("");
        setIsGenerating(true);
        setisloading(true);

        const controller = new AbortController();
        abortControllerRef.current = controller;

        // Keep the complete response outside the state updater.
        let completeResponse = "";

        try {
            const response = await fetch(
                `${API_URL}/api/chat/stream`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    credentials: "include",
                    signal: controller.signal,
                    body: JSON.stringify({
                        message,
                        threadid: currentid
                    })
                }
            );

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(errorText || "Request failed");
            }

            if (!response.body) {
                throw new Error(
                    "Streaming is not supported by this browser"
                );
            }

            await readStream(response, chunk => {
                completeResponse += chunk;

                setcurrnetchat(prev => {
                    const updated = [...prev];
                    const lastIndex = updated.length - 1;

                    if (updated[lastIndex]?.role === "assistant") {
                        updated[lastIndex] = {
                            ...updated[lastIndex],
                            content:
                                updated[lastIndex].content + chunk
                        };
                    }

                    return updated;
                });
            });

            // Synchronize the reply context after streaming.
            setreply(completeResponse);

            // Refresh sidebar so newly created conversations appear.
            await refreshThreads();

        } catch (error) {
            // Keep any partial response in the reply context.
            setreply(completeResponse);

            if (error.name === "AbortError") {
                toast.info("Generation stopped");
            } else {
                console.error("Streaming error:", error);
                toast.error(error.message || "Something went wrong");

                // Remove the empty assistant placeholder if generation failed.
                setcurrnetchat(prev => {
                    const last = prev[prev.length - 1];

                    if (
                        last?.role === "assistant" &&
                        !last.content
                    ) {
                        return prev.slice(0, -1);
                    }

                    return prev;
                });
            }

            // Refresh threads even if generation stopped after saving
            // a partial assistant response.
            await refreshThreads();

        } finally {
            setIsGenerating(false);
            setisloading(false);
            abortControllerRef.current = null;
        }
    }

    // Stop the current generation.
    function stopGeneration() {
        abortControllerRef.current?.abort();
    }

    // Regenerate the last assistant response.
    function regenerateResponse() {
        if (isGenerating || currentchat.length < 2) return;

        const lastMessage = currentchat[currentchat.length - 1];
        const previousMessage = currentchat[currentchat.length - 2];

        if (
            lastMessage.role !== "assistant" ||
            previousMessage.role !== "user"
        ) {
            toast.error("Cannot regenerate this response");
            return;
        }

        const userPrompt = previousMessage.content;

        setcurrnetchat(prev => prev.slice(0, -1));

        modelrequest(userPrompt, {
            addUserMessage: false
        });
    }

    // Start voice recording.
    async function startrecording() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true
            });

            const mediaRecorder = new MediaRecorder(stream);

            mediaRecorderRef.current = mediaRecorder;
            audioChunksRef.current = [];

            mediaRecorder.ondataavailable = event => {
                if (event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };

            mediaRecorder.onstop = async () => {
                const audioBlob = new Blob(audioChunksRef.current, {
                    type: "audio/webm"
                });

                stream.getTracks().forEach(track => track.stop());

                await transcribeAudio(audioBlob);
            };

            mediaRecorder.start();
            setisrecording(true);

        } catch (error) {
            toast.error(error.message || "Microphone access failed");
        }
    }

    // Stop voice recording.
    function stoprecording() {
        if (mediaRecorderRef.current) {
            mediaRecorderRef.current.stop();
            setisrecording(false);
        }
    }

    // Send recorded audio for transcription.
    async function transcribeAudio(audioBlob) {
        const formData = new FormData();

        formData.append("audio", audioBlob, "audio.webm");

        try {
            const response = await fetch(
                `${API_URL}/api/transcribe`,
                {
                    method: "POST",
                    credentials: "include",
                    body: formData
                }
            );

            if (!response.ok) {
                throw new Error("Transcription failed");
            }

            const data = await response.json();
            setprompt(data.text);

        } catch (error) {
            toast.error(error.message || "Something went wrong");
        }
    }

    return (
        <div className="chatwindow">
            <Chat modelrequest={modelrequest} isGenerating={isGenerating} regenerateResponse={regenerateResponse} />

            <div className="input" style={{ bottom: isnewchat ? "20rem" : "1.5rem" }}>
                <input
                    type="file"
                    ref={fileInputRef}
                    accept=".pdf,.txt,.docx"
                    hidden
                    onChange={uploadDocument}
                />

                <button
                    className="fileuploadbtn"
                    type="button"
                    disabled={isUploading || isGenerating}
                    onClick={() => fileInputRef.current?.click()}
                    title="Upload PDF, TXT or DOCX"
                >
                    {isUploading ? (
                        <i className="fa-solid fa-spinner fa-spin fileupload"></i>
                    ) : (
                        <i className="fa-solid fa-plus fileupload"></i>
                    )}
                </button>

                <input
                    type="text"
                    value={prompt}
                    placeholder="Ask anything"
                    disabled={isGenerating}
                    onChange={e => setprompt(e.target.value)}
                    onKeyDown={e => {
                        if (
                            e.key === "Enter" &&
                            !e.shiftKey &&
                            !isrecording
                        ) {
                            e.preventDefault();
                            modelrequest(prompt);
                        }
                    }}
                />
                {uploadedDocument && (
                    <div className="uploaded-document">
                        <i className="fa-solid fa-file-lines"></i>

                        <span title={uploadedDocument.filename}>
                            {uploadedDocument.filename}
                        </span>

                        <i className="fa-solid fa-check-circle"></i>
                    </div>
                )}
                <div className="submit">
                    <button
                        className="vocalbtn"
                        disabled={isGenerating}
                        onClick={() => {
                            if (!isrecording) {
                                startrecording();
                            } else {
                                stoprecording();
                            }
                        }}
                    >
                        {!isrecording ? (
                            <i className="fa-solid fa-microphone vocal"></i>
                        ) : (
                            <i className="fa-solid fa-record-vinyl"></i>
                        )}
                    </button>

                    {isGenerating ? (
                        <button
                            className="sendbtn stopbtn"
                            onClick={stopGeneration}
                            title="Stop generating"
                        >
                            <i className="fa-solid fa-stop"></i>
                        </button>
                    ) : (
                        <button
                            className="sendbtn"
                            disabled={!prompt.trim()}
                            onClick={() => modelrequest(prompt)}
                        >
                            <i className="fa-solid fa-paper-plane send"></i>
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}

export default Chatwindow;
