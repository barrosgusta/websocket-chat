import type { Message } from "../types";
import Avatar from "./Avatar";

export default function MessageBubble({
  user, text, timestamp, isMine, grouped,
}: Omit<Message, "id"> & { isMine: boolean; grouped: boolean }) {
  const date = new Date(timestamp);
  return (
    <article className={`message${isMine ? " message--mine" : ""}${grouped ? " message--grouped" : ""}`}>
      {!grouped && <Avatar name={user} />}
      <div className="message-content">
        <div className={grouped ? "sr-only" : "message-byline"}>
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
