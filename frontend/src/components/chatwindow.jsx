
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
    const fileInputRef = useRef(null);

    const [isGenerating, setIsGenerating] = useState(false);
    const [isUploading, setIsUploading] = useState(false);

    // Currently selected and processed document.
    const [uploadedDocument, setUploadedDocument] = useState(null);

    // Sources returned by the RAG backend.
    const [sources, setSources] = useState([]);

    // --------------------------------------------------
    // READ SERVER-SENT EVENTS
    // --------------------------------------------------

    async function readStream(response, onDelta, onSources) {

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

                if (parsed.type === "sources") {
                    onSources(parsed.sources || []);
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

                buffer += decoder.decode(value, {
                    stream: true
                });

                const events = buffer.split("\n\n");

                buffer = events.pop() || "";

                for (const event of events) {
                    processEvent(event);
                }
            }

            // Flush remaining decoder data.
            buffer += decoder.decode();

            // Process final incomplete event.
            if (buffer.trim()) {
                processEvent(buffer);
            }

        } finally {
            reader.releaseLock();
        }
    }

    // --------------------------------------------------
    // REFRESH THREADS
    // --------------------------------------------------

    async function refreshThreads() {

        try {

            const response = await fetch(
                `${API_URL}/api/threads`,
                {
                    method: "GET",
                    credentials: "include"
                }
            );

            if (!response.ok) {
                throw new Error("Could not refresh conversations");
            }

            const data = await response.json();

            setallthreads(data.allthreads);

        } catch (error) {

            console.error("Thread refresh error:", error);

            toast.error(
                "Could not refresh the conversation list"
            );
        }
    }

    // --------------------------------------------------
    // UPLOAD AND PROCESS DOCUMENT
    // --------------------------------------------------

    async function uploadDocument(event) {

        const file = event.target.files?.[0];

        if (!file) return;

        const allowedExtensions = [
            ".pdf",
            ".txt",
            ".docx"
        ];

        const extension = file.name
            .slice(file.name.lastIndexOf("."))
            .toLowerCase();

        if (!allowedExtensions.includes(extension)) {

            toast.error(
                "Only PDF, TXT and DOCX files are allowed."
            );

            event.target.value = "";
            return;
        }

        if (file.size > 10 * 1024 * 1024) {

            toast.error(
                "File size must be less than 10 MB."
            );

            event.target.value = "";
            return;
        }

        const formData = new FormData();

        formData.append("document", file);

        try {

            setIsUploading(true);

            // Clear previous selection while processing the new file.
            setUploadedDocument(null);
            setSources([]);

            // 1. Upload original document.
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

            toast.success(
                "Document uploaded. Extracting text..."
            );

            // 2. Process document and generate embeddings.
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
                    processData.message ||
                    "Document processing failed."
                );
            }

            // 3. Select the processed document for RAG chat.
            setUploadedDocument(processData.document);

            setSources([]);

            toast.success(
                `Document processed! ${processData.document.totalchunks} chunks created.`
            );

            console.log(
                "Processed document:",
                processData.document
            );

        } catch (error) {

            console.error("Document upload error:", error);

            toast.error(
                error.message || "Document upload failed."
            );

        } finally {

            setIsUploading(false);

            event.target.value = "";
        }
    }

    // --------------------------------------------------
    // MAIN STREAMING FUNCTION
    // --------------------------------------------------

    async function modelrequest(message, options = {}) {

        const { addUserMessage = true } = options;

        if (!message.trim() || isGenerating) return;

        if (isnewchat) {
            setisnewchat(false);
        }

        // Add user message to frontend.
        if (addUserMessage) {

            setcurrnetchat(prev => [
                ...prev,
                {
                    role: "user",
                    content: message
                }
            ]);
        }

        // Add empty assistant message for incoming tokens.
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

        // Clear previous answer's source references.
        setSources([]);

        const controller = new AbortController();

        abortControllerRef.current = controller;

        let completeResponse = "";

        try {

            // 1. Send question and selected document ID.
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
                        threadid: currentid,

                        // Null means normal chat.
                        documentId: uploadedDocument?.id || null
                    })
                }
            );

            if (!response.ok) {

                const errorData = await response.json().catch(
                    () => ({})
                );

                throw new Error(
                    errorData.message ||
                    "Request failed"
                );
            }

            if (!response.body) {
                throw new Error(
                    "Streaming is not supported by this browser"
                );
            }

            // 2. Read streamed response and source events.
            await readStream(
                response,

                // Incoming text chunks.
                chunk => {

                    completeResponse += chunk;

                    setcurrnetchat(prev => {

                        const updated = [...prev];

                        const lastIndex = updated.length - 1;

                        if (
                            updated[lastIndex]?.role === "assistant"
                        ) {

                            updated[lastIndex] = {
                                ...updated[lastIndex],

                                content:
                                    updated[lastIndex].content + chunk
                            };
                        }

                        return updated;
                    });
                },

                // Retrieved document sources.
                receivedSources => {
                    setSources(receivedSources);
                }
            );

            // 3. Synchronize reply context.
            setreply(completeResponse);

            // 4. Refresh sidebar.
            await refreshThreads();

        } catch (error) {

            setreply(completeResponse);

            if (error.name === "AbortError") {

                toast.info("Generation stopped");

            } else {

                console.error("Streaming error:", error);

                toast.error(
                    error.message || "Something went wrong"
                );

                // Remove empty assistant placeholder.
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

                setSources([]);
            }

            await refreshThreads();

        } finally {

            setIsGenerating(false);
            setisloading(false);

            abortControllerRef.current = null;
        }
    }

    // --------------------------------------------------
    // STOP GENERATION
    // --------------------------------------------------

    function stopGeneration() {
        abortControllerRef.current?.abort();
    }

    // --------------------------------------------------
    // REGENERATE RESPONSE
    // --------------------------------------------------

    function regenerateResponse() {

        if (isGenerating || currentchat.length < 2) return;

        const lastMessage =
            currentchat[currentchat.length - 1];

        const previousMessage =
            currentchat[currentchat.length - 2];

        if (
            lastMessage.role !== "assistant" ||
            previousMessage.role !== "user"
        ) {

            toast.error(
                "Cannot regenerate this response"
            );

            return;
        }

        const userPrompt = previousMessage.content;

        setcurrnetchat(prev => prev.slice(0, -1));

        // Reuses the currently selected document.
        modelrequest(userPrompt, {
            addUserMessage: false
        });
    }

    // --------------------------------------------------
    // REMOVE SELECTED DOCUMENT
    // --------------------------------------------------

    function removeSelectedDocument() {

        if (isGenerating) return;

        setUploadedDocument(null);
        setSources([]);

        toast.info(
            "Document removed from chat context"
        );
    }

    // --------------------------------------------------
    // VOICE RECORDING
    // --------------------------------------------------

    async function startrecording() {

        try {

            const stream =
                await navigator.mediaDevices.getUserMedia({
                    audio: true
                });

            const mediaRecorder =
                new MediaRecorder(stream);

            mediaRecorderRef.current = mediaRecorder;

            audioChunksRef.current = [];

            mediaRecorder.ondataavailable = event => {

                if (event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };

            mediaRecorder.onstop = async () => {

                const audioBlob = new Blob(
                    audioChunksRef.current,
                    {
                        type: "audio/webm"
                    }
                );

                stream.getTracks().forEach(
                    track => track.stop()
                );

                await transcribeAudio(audioBlob);
            };

            mediaRecorder.start();

            setisrecording(true);

        } catch (error) {

            toast.error(
                error.message || "Microphone access failed"
            );
        }
    }

    // --------------------------------------------------
    // STOP VOICE RECORDING
    // --------------------------------------------------

    function stoprecording() {

        if (mediaRecorderRef.current) {

            mediaRecorderRef.current.stop();

            setisrecording(false);
        }
    }

    // --------------------------------------------------
    // AUDIO TRANSCRIPTION
    // --------------------------------------------------

    async function transcribeAudio(audioBlob) {

        const formData = new FormData();

        formData.append(
            "audio",
            audioBlob,
            "audio.webm"
        );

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

            toast.error(
                error.message || "Something went wrong"
            );
        }
    }

    // --------------------------------------------------
    // JSX
    // --------------------------------------------------

    return (
        <div className="chatwindow">

            <Chat
                modelrequest={modelrequest}
                isGenerating={isGenerating}
                regenerateResponse={regenerateResponse}
                sources={sources}
            />

            <div
                className="input"
                style={{
                    bottom: isnewchat ? "20rem" : "1.5rem"
                }}
            >

                {/* Hidden document input */}
                <input
                    type="file"
                    ref={fileInputRef}
                    accept=".pdf,.txt,.docx"
                    hidden
                    onChange={uploadDocument}
                />

                {/* Upload button */}
                <button
                    className="fileuploadbtn"
                    type="button"
                    disabled={isUploading || isGenerating}
                    onClick={() =>
                        fileInputRef.current?.click()
                    }
                    title="Upload PDF, TXT or DOCX"
                >
                    {isUploading ? (

                        <i className="fa-solid fa-spinner fa-spin fileupload"></i>

                    ) : (

                        <i className="fa-solid fa-plus fileupload"></i>

                    )}
                </button>

                {/* Message input */}
                <input
                    type="text"
                    value={prompt}
                    placeholder={
                        uploadedDocument
                            ? "Ask a question about your document..."
                            : "Ask anything"
                    }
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

                {/* Selected document */}
                {uploadedDocument && (

                    <div className="uploaded-document">

                        <i className="fa-solid fa-file-lines"></i>

                        <span title={uploadedDocument.filename}>
                            {uploadedDocument.filename}
                        </span>

                        <i className="fa-solid fa-check-circle"></i>

                        <button
                            type="button"
                            disabled={isGenerating}
                            onClick={removeSelectedDocument}
                            title="Remove document from chat"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>

                    </div>
                )}

                {/* Voice and send controls */}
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
