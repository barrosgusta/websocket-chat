import { Hash, MessageSquareText, UsersRound } from "lucide-react";
import { useEffect, useRef } from "react";
import UserList from "./UserList";
import MessageBubble from "./MessageBubble";
import MessageInput from "./MessageInput";
import NameInput from "./NameInput";
import TypingIndicator from "./TypingIndicator";
import { useChatStore } from "../store/useChatStore";
import { useChatWebSocket } from "../hooks/useChatWebSocket";
import { useChatHistory } from "../hooks/useChatHistory";

const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:8080/ws";
const connectionLabel = {
  idle: "Guest",
  connecting: "Connecting…",
  connected: "Connected",
  reconnecting: "Reconnecting…",
};

export default function ChatRoom() {
  const messages = useChatStore((state) => state.messages);
  const user = useChatStore((state) => state.user);
  const leave = useChatStore((state) => state.leave);
  const { historyStatus, refreshHistory } = useChatHistory();
  const { send, connection } = useChatWebSocket(WS_URL, refreshHistory);
  const typingTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const transcript = useRef<HTMLDivElement>(null);

  function handleTypingStart() {
    if (!typingTimeout.current) send({ type: "TYPING_START" });
    clearTimeout(typingTimeout.current);
    typingTimeout.current = setTimeout(handleTypingStop, 2000);
  }

  function handleTypingStop() {
    if (typingTimeout.current) send({ type: "TYPING_STOP" });
    clearTimeout(typingTimeout.current);
    typingTimeout.current = undefined;
  }

  useEffect(() => {
    return () => {
      clearTimeout(typingTimeout.current);
      typingTimeout.current = undefined;
    };
  }, [connection]);

  useEffect(() => {
    const log = transcript.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  return (
    <div className="room-layout">
      <section className="room" aria-labelledby="room-name">
        <header className="room-header">
          <div className="room-title">
            <div className="room-icon"><Hash size={20} aria-hidden="true" /></div>
            <h2 id="room-name">General</h2>
          </div>
          <div className={`connection connection--${connection}`} role="status">
            <span className="status-dot" aria-hidden="true" />
            {connectionLabel[connection]}
          </div>
        </header>
        {historyStatus === "unavailable" && (
          <p className="history-status" role="status">Saved history is temporarily unavailable.</p>
        )}
        <div ref={transcript} className="transcript" role="log" aria-label="Messages" tabIndex={0}>
          {!messages.length && (
            <div className="empty-chat">
              <div className="room-icon"><MessageSquareText size={23} aria-hidden="true" /></div>
              <p>{historyStatus === "loading" ? "Loading history…" : "Start the conversation"}</p>
            </div>
          )}
          {messages.map((message) => (
            <MessageBubble key={message.id} {...message} isMine={message.user === user?.name} />
          ))}
        </div>
        <div className="room-footer">
          <TypingIndicator />
          <MessageInput
            onSend={(text) => send({ type: "MESSAGE", text })}
            onTypingStart={handleTypingStart}
            onTypingStop={handleTypingStop}
            disabled={connection !== "connected"}
            placeholder={user ? "Message #general" : "Join the room to send messages"}
          />
        </div>
      </section>

      <aside className="room-sidebar" aria-label="Room members">
        <div className="sidebar-header">
          <UsersRound size={18} aria-hidden="true" />
          <h2>Online users</h2>
        </div>
        <UserList connected={connection === "connected"} />
        <div className="sidebar-session">
          {user ? (
            <button type="button" className="button button--secondary" onClick={leave}>Leave room</button>
          ) : <NameInput />}
        </div>
      </aside>
    </div>
  );
}
