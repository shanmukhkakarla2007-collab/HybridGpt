
import "../components_css/chat.css";
import Mycontext from "../mycontext";
import { useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";
import axios from "axios";

const API_URL = "https://backend-u54n.onrender.com";

function Chat({
    modelrequest,
    isGenerating,
    regenerateResponse,
    sources = []
}) {
    const {
        isnewchat,
        currentchat,
        setcurrnetchat,
        currentid,
        editidx,
        seteditidx,
        editmsg,
        seteditmsg
    } = useContext(Mycontext);

    const [textareavalue, settextareavalue] = useState("");

    useEffect(() => {
        const chatWindow = document.querySelector(".chatwindow");

        if (chatWindow) {
            chatWindow.scrollTo({
                top: chatWindow.scrollHeight,
                behavior: "smooth"
            });
        }
    }, [currentchat]);

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            toast.success("Copied to clipboard");
        } catch (error) {
            toast.error("Unable to copy");
        }
    }

    function editinput(idx, content) {
        seteditidx(idx);
        seteditmsg(content);
        settextareavalue(content);
    }

    function canceledit() {
        seteditidx(null);
        seteditmsg("");
        settextareavalue("");
    }

    async function sendedit() {
        if (!textareavalue.trim()) {
            toast.error("Message cannot be empty");
            return;
        }

        try {
            await axios.put(
                `${API_URL}/api/threads/${currentid}/edit`,
                { index: editidx },
                { withCredentials: true }
            );

            setcurrnetchat(prev =>
                prev.filter((chat, idx) => idx < editidx)
            );

            const editedMessage = textareavalue.trim();

            canceledit();

            modelrequest(editedMessage);

        } catch (error) {
            toast.error(
                error.response?.data?.message ||
                error.response?.data ||
                "Something went wrong"
            );
        }
    }

    return (
        <div className="chat">

            {isnewchat && (
                <h2 className="chat-heading">
                    Where should we begin?
                </h2>
            )}

            {currentchat.map((chat, idx) => {

                if (chat.role === "user") {
                    return (
                        idx === editidx ? (

                            <div className="editcontainer" key={idx}>
                                <textarea
                                    value={textareavalue}
                                    onChange={e => {
                                        settextareavalue(e.target.value);
                                        seteditmsg(e.target.value);
                                    }}
                                    autoFocus
                                />

                                <div className="editbuttons">
                                    <button
                                        className="cancel"
                                        onClick={canceledit}
                                    >
                                        Cancel
                                    </button>

                                    <button
                                        className="send"
                                        onClick={sendedit}
                                    >
                                        Send
                                    </button>
                                </div>
                            </div>

                        ) : (

                            <div className="userdiv" key={idx}>
                                <span className="userresponse">
                                    {chat.content}
                                </span>

                                <div className="editchat">
                                    <button
                                        disabled={isGenerating}
                                        onClick={() =>
                                            editinput(idx, chat.content)
                                        }
                                        title="Edit message"
                                    >
                                        <i className="fa-solid fa-pen"></i>
                                    </button>
                                </div>
                            </div>
                        )
                    );
                }

                const isLastAssistant =
                    idx === currentchat.length - 1;

                return (
                    <div className="gptduiv" key={idx}>

                        <ReactMarkdown
                            rehypePlugins={[rehypeHighlight]}
                            components={{
                                pre({ children, ...props }) {
                                    return (
                                        <div className="code-container">

                                            <button
                                                className="copy-code-btn"
                                                onClick={() => {
                                                    const codeElement =
                                                        children?.props?.children;

                                                    copyText(
                                                        typeof codeElement === "string"
                                                            ? codeElement
                                                            : String(codeElement ?? "")
                                                    );
                                                }}
                                                title="Copy code"
                                            >
                                                <i className="fa-regular fa-copy"></i>
                                                Copy
                                            </button>

                                            <pre {...props}>
                                                {children}
                                            </pre>

                                        </div>
                                    );
                                }
                            }}
                        >
                            {chat.content}
                        </ReactMarkdown>

                        {/* RAG source references */}
                        {isLastAssistant && sources.length > 0 && (
                            <div className="rag-sources">

                                <h4>
                                    <i className="fa-solid fa-book-open"></i>
                                    Sources
                                </h4>

                                {sources.map((source, index) => (
                                    <div
                                        className="rag-source-item"
                                        key={source.chunk || index}
                                    >
                                        <span>
                                            Source {index + 1}
                                        </span>

                                        {source.page != null && (
                                            <span>
                                                Page {source.page}
                                            </span>
                                        )}

                                        {Number.isFinite(Number(source.score)) && (
                                            <span className="source-score">
                                                Similarity:{" "}
                                                {Number(source.score).toFixed(3)}
                                            </span>
                                        )}
                                    </div>
                                ))}

                            </div>
                        )}

                        {chat.content && (
                            <div className="assistant-actions">

                                <button
                                    onClick={() => copyText(chat.content)}
                                    title="Copy response"
                                >
                                    <i className="fa-regular fa-copy"></i>
                                </button>

                                {isLastAssistant && !isGenerating && (
                                    <button
                                        onClick={regenerateResponse}
                                        title="Regenerate response"
                                    >
                                        <i className="fa-solid fa-rotate-right"></i>
                                    </button>
                                )}

                            </div>
                        )}

                        {isLastAssistant && isGenerating && (
                            <span className="streaming-indicator">
                                <span></span>
                                Generating...
                            </span>
                        )}

                    </div>
                );
            })}

        </div>
    );
}

export default Chat;
