import { ArrowUp } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent } from "react";

type Props = {
  onSend: (message: string) => boolean;
  onTypingStart: () => void;
  onTypingStop: () => void;
  disabled: boolean;
  placeholder: string;
};

export default function MessageInput({
  onSend, onTypingStart, onTypingStop, disabled, placeholder,
}: Props) {
  const [message, setMessage] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = message.trim();
    if (disabled || !text || !onSend(text)) return;
    setMessage("");
    onTypingStop();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <form className="composer" onSubmit={handleSubmit}>
      <textarea
        className="composer-field"
        aria-label="Message"
        aria-describedby={disabled ? undefined : "composer-help"}
        value={message}
        onChange={(event) => {
          setMessage(event.target.value);
          if (event.target.value) onTypingStart();
          else onTypingStop();
        }}
        placeholder={placeholder}
        maxLength={256}
        disabled={disabled}
        rows={1}
        enterKeyHint="send"
        onKeyDown={handleKeyDown}
      />
      <div className="composer-toolbar">
        <span id="composer-help" className="composer-help">Enter to send · Shift+Enter for a new line</span>
        <button className="button send-button" type="submit" disabled={disabled || !message.trim()} aria-label="Send">
          <ArrowUp size={17} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
