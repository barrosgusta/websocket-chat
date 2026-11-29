import { Send } from "lucide-react";
import { useState, type FormEvent } from "react";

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

  return (
    <form className="composer" onSubmit={handleSubmit}>
      <input
        className="field"
        aria-label="Message"
        value={message}
        onChange={(event) => {
          setMessage(event.target.value);
          if (event.target.value) onTypingStart();
          else onTypingStop();
        }}
        placeholder={placeholder}
        maxLength={256}
        disabled={disabled}
        autoComplete="off"
      />
      <button className="button" type="submit" disabled={disabled || !message.trim()}>
        <Send size={16} aria-hidden="true" />
        Send
      </button>
    </form>
  );
}
