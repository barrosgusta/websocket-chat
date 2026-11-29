import type { Message } from "../types";

export default function MessageBubble({
  user, text, timestamp, isMine,
}: Omit<Message, "id"> & { isMine: boolean }) {
  const date = new Date(timestamp);
  return (
    <article className={`message ${isMine ? "message--mine" : ""}`}>
      <span className="avatar" aria-hidden="true">{[...user][0]?.toUpperCase()}</span>
      <div className="message-content">
        <div className="message-byline">
          <strong>{user}</strong>
          <time dateTime={timestamp} title={date.toLocaleString()}>
            {date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </time>
        </div>
        <p className="message-text">{text}</p>
      </div>
    </article>
  );
}
