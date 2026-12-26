import { useContext, useState, useEffect } from "react";
import "../components_css/sidebar.css";
import Mycontext from "../mycontext";
import axios from "axios";
import { toast } from "react-toastify";
import Profile from "./profile";

const API_URL = "https://backend-u54n.onrender.com";

function Sidebar() {
    const {
    allthreads,
    setallthreads,
    setisnewchat,
    setcurrnetchat,
    currentid,
    setcurrentid,
    setSelectedDocuments
} = useContext(Mycontext);

    const [editingId, setEditingId] = useState(null);
    const [newTitle, setNewTitle] = useState("");
    const [activeMenu, setActiveMenu] = useState(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [searchResults, setSearchResults] = useState([]);
    const [isSearching, setIsSearching] = useState(false);



    useEffect(() => {
        const query = searchQuery.trim();

        if (!query) {
            setSearchResults([]);
            setIsSearching(false);
            return;
        }

        const controller = new AbortController();

        const timer = setTimeout(async () => {
            try {
                setIsSearching(true);

                const response = await axios.get(
                    `${API_URL}/api/threads/search`,
                    {
                        params: { q: query },
                        withCredentials: true,
                        signal: controller.signal
                    }
                );

                setSearchResults(response.data.results || []);
            } catch (err) {
                if (err.code !== "ERR_CANCELED") {
                    toast.error("Failed to search conversations");
                }
            } finally {
                if (!controller.signal.aborted) {
                    setIsSearching(false);
                }
            }
        }, 400);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [searchQuery]);


    function newchat() {
    setcurrentid(crypto.randomUUID());
    setisnewchat(true);
    setcurrnetchat([]);
    setSelectedDocuments([]);
    setEditingId(null);
    setNewTitle("");
    setActiveMenu(null);
}

    async function oldchat(threadid) {
    setcurrentid(threadid);
    setisnewchat(false);

    try {
        const [chatResponse, contextResponse] = await Promise.all([
            axios.get(
                `${API_URL}/api/threads/${threadid}`,
                { withCredentials: true }
            ),

            axios.get(
                `${API_URL}/api/threads/${threadid}/context`,
                { withCredentials: true }
            )
        ]);

        // Restore conversation messages
        setcurrnetchat(chatResponse.data);

        // Restore documents attached to this conversation
        setSelectedDocuments(
            contextResponse.data.selectedDocuments || []
        );

    } catch (error) {
        toast.error(
            error.response?.data?.message ||
            "Unable to open conversation"
        );
    }
}

    function startRename(thread) {
        setEditingId(thread.threadid);
        setNewTitle(thread.title || "");
        setActiveMenu(null);
    }

    async function saveRename(threadid) {
        const trimmedTitle = newTitle.trim();

        if (!trimmedTitle) {
            toast.error("Conversation name cannot be empty");
            return;
        }

        if (trimmedTitle.length > 100) {
            toast.error("Title cannot exceed 100 characters");
            return;
        }

        try {
            const response = await axios.put(
                `${API_URL}/api/threads/${threadid}/rename`,
                { title: trimmedTitle },
                { withCredentials: true }
            );

            const updatedConversation = response.data?.conversation;

            if (!updatedConversation) {
                throw new Error("The server did not return the updated conversation.");
            }

            setallthreads((prev) =>
                prev.map((thread) =>
                    thread.threadid === threadid ? updatedConversation : thread
                )
            );

            setEditingId(null);
            setNewTitle("");
            toast.success("Conversation renamed successfully");
        } catch (err) {
            toast.error(
                err.response?.data?.message ||
                (typeof err.response?.data === "string" ? err.response.data : null) ||
                err.message ||
                "Failed to rename conversation"
            );
        }
    }

    function cancelRename() {
        setEditingId(null);
        setNewTitle("");
    }

    async function updatePin(threadid, shouldPin) {
        const action = shouldPin ? "pin" : "unpin";

        try {
            const response = await axios.put(
                `${API_URL}/api/threads/${threadid}/${action}`,
                {},
                { withCredentials: true }
            );

            setallthreads((prev) =>
                prev.map((thread) =>
                    thread.threadid === threadid ? response.data : thread
                )
            );

            setActiveMenu(null);
        } catch (err) {
            toast.error(
                err.response?.data?.message ||
                (typeof err.response?.data === "string" ? err.response.data : null) ||
                `Failed to ${action} conversation`
            );
        }
    }

    async function deletethread(threadid) {
        try {
            await axios.delete(
                `${API_URL}/api/threads/${threadid}`,
                { withCredentials: true }
            );

            setallthreads((prev) =>
                prev.filter((thread) => thread.threadid !== threadid)
            );

            if (currentid === threadid) {
                newchat();
            }

            setActiveMenu(null);
            toast.success("Conversation deleted successfully");
        } catch (err) {
            toast.error(
                err.response?.data?.message ||
                (typeof err.response?.data === "string" ? err.response.data : null) ||
                "Failed to delete conversation"
            );
        }
    }

    function renderThread(thread, pinned = false) {
        const isEditing = editingId === thread.threadid;
        const isMenuOpen = activeMenu === thread.threadid;

        return (
            <li
                key={thread.threadid}
                onClick={() => {
                    if (!isEditing) oldchat(thread.threadid);
                }}
                className={currentid === thread.threadid ? "active-thread" : ""}
            >
                <div className="thread-info">
                    <i className="fa-regular fa-comment" aria-hidden="true"></i>

                    {isEditing ? (
                        <input
                            className="rename-input"
                            value={newTitle}
                            autoFocus
                            maxLength={100}
                            aria-label="Conversation name"
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setNewTitle(e.target.value)}
                            onKeyDown={(e) => {
                                e.stopPropagation();

                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    saveRename(thread.threadid);
                                }

                                if (e.key === "Escape") {
                                    cancelRename();
                                }
                            }}
                        />
                    ) : (
                        <span title={thread.title}>{thread.title || "Untitled conversation"}</span>
                    )}
                </div>

                <div
                    className="thread-actions"
                    onClick={(e) => e.stopPropagation()}
                >
                    {isEditing ? (
                        <>
                            <button
                                type="button"
                                title="Save"
                                aria-label="Save conversation name"
                                onClick={() => saveRename(thread.threadid)}
                            >
                                <i className="fa-solid fa-check" aria-hidden="true"></i>
                            </button>

                            <button
                                type="button"
                                title="Cancel"
                                aria-label="Cancel renaming"
                                onClick={cancelRename}
                            >
                                <i className="fa-solid fa-xmark" aria-hidden="true"></i>
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                type="button"
                                title="More options"
                                aria-label={`More options for ${thread.title || "conversation"}`}
                                aria-expanded={isMenuOpen}
                                onClick={() =>
                                    setActiveMenu(isMenuOpen ? null : thread.threadid)
                                }
                            >
                                <i className="fa-solid fa-ellipsis" aria-hidden="true"></i>
                            </button>

                            {isMenuOpen && (
                                <div className="thread-menu">
                                    <button
                                        type="button"
                                        onClick={() => startRename(thread)}
                                    >
                                        <i className="fa-solid fa-pen" aria-hidden="true"></i>
                                        <span>Rename</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => updatePin(thread.threadid, !pinned)}
                                    >
                                        <i
                                            className={`fa-solid fa-thumbtack${pinned ? " unpin-icon" : ""}`}
                                            aria-hidden="true"
                                        ></i>
                                        <span>{pinned ? "Unpin" : "Pin"}</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => deletethread(thread.threadid)}
                                    >
                                        <i className="fa-regular fa-trash-can" aria-hidden="true"></i>
                                        <span>Delete</span>
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </li>
        );
    }

    const pinnedThreads = (allthreads || []).filter((thread) => thread.ispinned);
    const recentThreads = (allthreads || []).filter((thread) => !thread.ispinned);

    return (
        <div className="sidebar">
            <div className="sidebar-nav">
                <div className="nav-logos">
                    <button type="button" onClick={newchat}>
                        <h5 className="name">ChatGPT</h5>
                    </button>
                </div>
                <div className="conversation-search">
                        <i className="fa-solid fa-magnifying-glass"></i>

                        <input
                            type="text"
                            placeholder="Search conversations..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />

                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery("")}
                                title="Clear search"
                            >
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        )}
                    </div>
                <button
                    type="button"
                    className="btn new-chat"
                    onClick={newchat}
                >
                    <i className="fa-regular fa-pen-to-square" aria-hidden="true"></i>
                    <span className="mx-2">New chat</span>
                </button>
            </div>


            <div className="siderbar-body">
                {searchQuery.trim() ? (
                    <div className="search-results">
                        <h5>Search Results</h5>

                        {isSearching && <p>Searching...</p>}

                        {!isSearching && searchResults.length === 0 && (
                            <p className="no-results">
                                No conversations found.
                            </p>
                        )}

                        {!isSearching && searchResults.map((thread) => (
                            <div
                                className="search-result-item"
                                key={thread.threadid}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                    oldchat(thread.threadid);
                                    setSearchQuery("");
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        oldchat(thread.threadid);
                                        setSearchQuery("");
                                    }
                                }}
                            >
                                <div className="result-title">
                                    <i className="fa-regular fa-comment"></i>
                                    <span>{thread.title || "Untitled conversation"}</span>
                                </div>

                                <small>
                                    Found in {thread.matchedIn === "title"
                                        ? "conversation title"
                                        : "message"}
                                </small>

                                <p>{thread.snippet}</p>
                            </div>
                        ))}
                    </div>
                ) : (
                    <>
                        {pinnedThreads.length > 0 && (
                            <>
                                <h5>Pinned</h5>
                                <ul>
                                    {pinnedThreads.map((thread) =>
                                        renderThread(thread, true)
                                    )}
                                </ul>
                            </>
                        )}

                        {recentThreads.length > 0 && (
                            <>
                                <h5>Recent</h5>
                                <ul>
                                    {recentThreads.map((thread) =>
                                        renderThread(thread, false)
                                    )}
                                </ul>
                            </>
                        )}
                    </>
                )}
            </div>

            <div className="sidebar-fotter">
                <Profile />
            </div>
        </div>
    );
}

export default Sidebar;
