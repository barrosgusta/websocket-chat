import { ArrowDown, Hash, LogOut, MessagesSquare } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import UserList from "./UserList";
import MessageBubble from "./MessageBubble";
import MessageInput from "./MessageInput";
import NameInput from "./NameInput";
import TypingIndicator from "./TypingIndicator";
import { useChatStore } from "../store/useChatStore";
import { useChatWebSocket } from "../hooks/useChatWebSocket";
import { useChatHistory } from "../hooks/useChatHistory";

const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:8080/ws";
const hostedDemo = import.meta.env.VITE_HOSTED_DEMO === "true";
const connectionLabel = {
  idle: "Guest",
  connecting: "Connecting…",
  connected: "Connected",
  reconnecting: "Reconnecting…",
};
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const groupInterval = 5 * 60 * 1000;

export default function ChatRoom() {
  const messages = useChatStore((state) => state.messages);
  const user = useChatStore((state) => state.user);
  const memberCount = useChatStore((state) => state.users.length);
  const leave = useChatStore((state) => state.leave);
  const { historyStatus, refreshHistory } = useChatHistory();
  const { send, connection } = useChatWebSocket(WS_URL, refreshHistory);
  const typingTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const transcript = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const today = new Date().toDateString();

  function scrollToLatest() {
    const log = transcript.current;
    if (log) log.scrollTop = log.scrollHeight;
    followLatest.current = true;
    setShowLatest(false);
  }

  function handleTranscriptScroll() {
    const log = transcript.current;
    if (!log) return;
    followLatest.current = log.scrollHeight - log.scrollTop - log.clientHeight < 72;
    setShowLatest(!followLatest.current);
  }

  function handleSend(text: string) {
    if (!send({ type: "MESSAGE", text })) return false;
    scrollToLatest();
    return true;
  }

  function handleLeave() {
    send({ type: "LEAVE" });
    leave();
  }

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

  useLayoutEffect(() => {
    const log = transcript.current;
    if (log && followLatest.current) log.scrollTop = log.scrollHeight;
  }, [messages]);

  return (
    <div className="room-layout">
      <aside className="room-sidebar" aria-label="Room members">
        <header className="workspace-header">
          <div className="brand-icon"><MessagesSquare size={18} aria-hidden="true" /></div>
          <h1>Relay Chat</h1>
        </header>
        <nav className="sidebar-nav" aria-label="Rooms">
          <p className="sidebar-label">Rooms</p>
          <a className="sidebar-room" href="#messages">
            <Hash size={15} aria-hidden="true" />
            General
          </a>
        </nav>
        <div className="sidebar-presence">
          <header className="sidebar-header">
            <h2>Online users</h2>
            {memberCount > 0 && <span aria-hidden="true">{memberCount}</span>}
          </header>
          <UserList connected={connection === "connected"} />
        </div>
        <div className={user ? "sidebar-session sidebar-session--joined" : "sidebar-session"}>
          {user ? (
            <button type="button" className="button button--secondary" onClick={handleLeave}>
              <LogOut size={15} aria-hidden="true" />
              Leave room
            </button>
          ) : <NameInput />}
        </div>
      </aside>

      <section className="room" aria-labelledby="room-name">
        <header className="room-header">
          <div className="room-title">
            <div className="room-icon"><Hash size={18} aria-hidden="true" /></div>
            <h2 id="room-name">General</h2>
          </div>
          <div className={`connection connection--${connection}`} role="status">
            <span className="status-dot" aria-hidden="true" />
            {connectionLabel[connection]}
          </div>
        </header>
        {hostedDemo && (
          <p className="demo-notice">Shared demo room. Use a nickname and sample messages.</p>
        )}
        {historyStatus === "unavailable" && (
          <p className="history-status" role="status">Saved history is temporarily unavailable.</p>
        )}
        <div
          id="messages"
          ref={transcript}
          className="transcript"
          role="log"
          aria-label="Messages"
          tabIndex={0}
          onScroll={handleTranscriptScroll}
        >
          <div className="transcript-inner">
            {messages.length === 0 && (
              <div className="empty-chat">
                <div className="empty-icon"><MessagesSquare size={24} aria-hidden="true" /></div>
                <p>{historyStatus === "loading" ? "Loading history…" : "Start the conversation"}</p>
                {historyStatus !== "loading" && (
                  <span>{user ? "Send a message to say hello." : "Join General to send your first message."}</span>
                )}
              </div>
            )}
            {messages.map((message, index) => {
              const previous = messages[index - 1];
              const date = new Date(message.timestamp);
              const previousDate = previous ? new Date(previous.timestamp) : undefined;
              const startsDay = date.toDateString() !== previousDate?.toDateString();
              const grouped = previousDate !== undefined && !startsDay && previous?.user === message.user
                && date.getTime() - previousDate.getTime() <= groupInterval;

              return (
                <Fragment key={message.id}>
                  {startsDay && (
                    <div className="day-divider">
                      {date.toDateString() === today ? "Today" : dayFormat.format(date)}
                    </div>
                  )}
                  <MessageBubble {...message} isMine={message.user === user?.name} grouped={grouped} />
                </Fragment>
              );
            })}
          </div>
        </div>
        <div className="room-footer">
          {showLatest && (
            <button
              type="button"
              className="button button--secondary jump-button"
              onClick={() => {
                scrollToLatest();
                transcript.current?.focus({ preventScroll: true });
              }}
            >
              <ArrowDown size={14} aria-hidden="true" />
              Jump to latest
            </button>
          )}
          <TypingIndicator />
          <MessageInput
            onSend={handleSend}
            onTypingStart={handleTypingStart}
            onTypingStop={handleTypingStop}
            disabled={connection !== "connected"}
            placeholder={user ? "Message #general" : "Join to send messages"}
          />
        </div>
      </section>
    </div>
  );
}
