
import "../components_css/chatwindow.css";
import Chat from "./chat";
import Mycontext from "../mycontext";
import { useContext, useRef, useState } from "react";
import { toast } from "react-toastify";

const API_URL = "https://backend-u54n.onrender.com";
const MAX_SELECTED_DOCUMENTS = 10;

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
        setisloading,
        uploadedDocuments,
        setUploadedDocuments,
        selectedDocuments,
        setSelectedDocuments
    } = useContext(Mycontext);

    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const abortControllerRef = useRef(null);
    const fileInputRef = useRef(null);

    const [isGenerating, setIsGenerating] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [showDocumentMenu, setShowDocumentMenu] = useState(false);
    const [sources, setSources] = useState([]);

    // DOCUMENT HELPERS

    function getDocumentId(document) {
        return String(document.id || document._id);
    }

    function isDocumentSelected(documentId) {
        return selectedDocuments.some(
            document => getDocumentId(document) === String(documentId)
        );
    }

    // SAVE SELECTED DOCUMENTS

    async function saveSelectedDocuments(documents) {

        if (isnewchat) return;

        try {

            const documentIds = documents.map(getDocumentId);

            const response = await fetch(
                `${API_URL}/api/threads/${currentid}/documents`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    credentials: "include",
                    body: JSON.stringify({ documentIds })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Could not save document selection."
                );
            }

        } catch (error) {

            console.error("Document selection save error:", error);
            toast.error("Could not save document selection.");
        }
    }

    // SELECT / REMOVE DOCUMENT

    function handleDocumentSelection(document, checked) {

        if (isGenerating) return;

        const documentId = getDocumentId(document);

        let updatedDocuments;

        if (checked) {

            if (isDocumentSelected(documentId)) return;

            if (selectedDocuments.length >= MAX_SELECTED_DOCUMENTS) {
                toast.warning("You can select up to 10 documents.");
                return;
            }

            updatedDocuments = [...selectedDocuments, document];

        } else {

            updatedDocuments = selectedDocuments.filter(
                item => getDocumentId(item) !== documentId
            );
        }

        setSelectedDocuments(updatedDocuments);
        setSources([]);

        saveSelectedDocuments(updatedDocuments);
    }

    // READ SERVER-SENT EVENTS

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

                buffer += decoder.decode(value, { stream: true });

                const events = buffer.split("\n\n");
                buffer = events.pop() || "";

                for (const event of events) {
                    processEvent(event);
                }
            }

            buffer += decoder.decode();

            if (buffer.trim()) {
                processEvent(buffer);
            }

        } finally {
            reader.releaseLock();
        }
    }

    // REFRESH THREADS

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
            toast.error("Could not refresh the conversation list");
        }
    }

    // REFRESH DOCUMENT LIBRARY

    async function refreshDocuments() {

        const response = await fetch(
            `${API_URL}/api/documents`,
            {
                method: "GET",
                credentials: "include"
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.message || "Could not refresh document library."
            );
        }

        setUploadedDocuments(data.documents || []);
    }

    // UPLOAD AND PROCESS DOCUMENT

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
            setSources([]);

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

            toast.success("Document uploaded. Processing...");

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

            const processedDocument = processData.document;

            await refreshDocuments();

            const newId = getDocumentId(processedDocument);

            if (!isDocumentSelected(newId)) {

                if (selectedDocuments.length >= MAX_SELECTED_DOCUMENTS) {

                    toast.warning(
                        "Document uploaded, but you already have 10 selected documents."
                    );

                } else {

                    const updatedDocuments = [
                        ...selectedDocuments,
                        processedDocument
                    ];

                    setSelectedDocuments(updatedDocuments);
                    await saveSelectedDocuments(updatedDocuments);
                }
            }

            setShowDocumentMenu(false);

            toast.success(
                `Document processed! ${processedDocument.totalchunks} chunks created.`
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

    // MAIN STREAMING FUNCTION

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
        setSources([]);

        const controller = new AbortController();
        abortControllerRef.current = controller;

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
                        threadid: currentid,
                        documentIds: selectedDocuments.map(
                            document => getDocumentId(document)
                        )
                    })
                }
            );

            if (!response.ok) {

                const errorData = await response.json().catch(
                    () => ({})
                );

                throw new Error(
                    errorData.message || "Request failed"
                );
            }

            if (!response.body) {
                throw new Error(
                    "Streaming is not supported by this browser"
                );
            }

            await readStream(
                response,

                chunk => {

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
                },

                receivedSources => {
                    setSources(receivedSources);
                }
            );

            setreply(completeResponse);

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

    // STOP GENERATION

    function stopGeneration() {
        abortControllerRef.current?.abort();
    }

    // REGENERATE RESPONSE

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

    // VOICE RECORDING

    async function startrecording() {

        try {

            const stream =
                await navigator.mediaDevices.getUserMedia({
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

                const audioBlob = new Blob(
                    audioChunksRef.current,
                    { type: "audio/webm" }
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

    // STOP VOICE RECORDING

    function stoprecording() {

        if (mediaRecorderRef.current) {
            mediaRecorderRef.current.stop();
            setisrecording(false);
        }
    }

    // AUDIO TRANSCRIPTION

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

    // JSX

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

                {/* Hidden file input */}

                <input
                    type="file"
                    ref={fileInputRef}
                    accept=".pdf,.txt,.docx"
                    hidden
                    onChange={uploadDocument}
                />

                {/* Selected documents */}

                {selectedDocuments.length > 0 && (

                    <div className="selected-documents">

                        {selectedDocuments.map(document => {

                            const documentId = getDocumentId(document);

                            return (

                                <div
                                    className="selected-document-chip"
                                    key={documentId}
                                >

                                    <i className="fa-solid fa-file-lines"></i>

                                    <span
                                        title={
                                            document.filename ||
                                            document.originalname
                                        }
                                    >
                                        {document.filename ||
                                            document.originalname}
                                    </span>

                                    <i className="fa-solid fa-check-circle"></i>

                                    <button
                                        type="button"
                                        disabled={isGenerating}
                                        onClick={() =>
                                            handleDocumentSelection(
                                                document,
                                                false
                                            )
                                        }
                                        title="Remove document from chat"
                                    >
                                        <i className="fa-solid fa-xmark"></i>
                                    </button>

                                </div>
                            );
                        })}

                    </div>
                )}

                {/* Document popup */}

                {showDocumentMenu && (

                    <div className="document-menu">

                        <div className="document-library">

                            <p className="document-menu-title">
                                My documents
                            </p>

                            {uploadedDocuments.filter(
                                document => document.status === "completed"
                            ).length === 0 ? (

                                <p className="empty-documents">
                                    No documents uploaded yet.
                                </p>

                            ) : (

                                uploadedDocuments
                                    .filter(
                                        document =>
                                            document.status === "completed"
                                    )
                                    .map(document => {

                                        const documentId =
                                            getDocumentId(document);

                                        return (

                                            <label
                                                className="document-option"
                                                key={documentId}
                                            >

                                                <input
                                                    type="checkbox"
                                                    checked={isDocumentSelected(documentId)}
                                                    disabled={isGenerating}
                                                    onChange={event =>
                                                        handleDocumentSelection(
                                                            document,
                                                            event.target.checked
                                                        )
                                                    }
                                                />

                                                <i className="fa-solid fa-file-pdf"></i>

                                                <span>
                                                    {document.filename ||
                                                        document.originalname}
                                                </span>

                                            </label>
                                        );
                                    })
                            )}

                        </div>

                        <button
                            type="button"
                            className="menu-upload-btn"
                            disabled={isUploading || isGenerating}
                            onClick={() =>
                                fileInputRef.current?.click()
                            }
                        >

                            {isUploading ? (
                                <i className="fa-solid fa-spinner fa-spin"></i>
                            ) : (
                                <i className="fa-solid fa-upload"></i>
                            )}

                            Upload a document

                        </button>

                    </div>
                )}

                {/* Plus button */}

                <button
                    className="fileuploadbtn"
                    type="button"
                    disabled={isUploading || isGenerating}
                    onClick={() =>
                        setShowDocumentMenu(previous => !previous)
                    }
                    title="Add documents"
                >
                    <i className="fa-solid fa-plus fileupload"></i>
                </button>

                {/* Message input */}

                <input
                    type="text"
                    value={prompt}
                    placeholder={
                        selectedDocuments.length > 0
                            ? "Ask a question about your documents..."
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
