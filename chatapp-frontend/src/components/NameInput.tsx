import { ArrowRight } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useChatStore } from "../store/useChatStore";

export default function NameInput() {
  const [name, setName] = useState("");
  const join = useChatStore((state) => state.join);
  const error = useChatStore((state) => state.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim()) join(name.trim());
  }

  return (
    <form className="join-form" onSubmit={handleSubmit}>
      <label htmlFor="display-name">Display name</label>
      <input
        id="display-name"
        className="field"
        placeholder="Enter your name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={20}
        autoComplete="off"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "join-error" : undefined}
        required
      />
      {error && <p id="join-error" className="form-error" role="alert">{error}</p>}
      <button type="submit" className="button" disabled={!name.trim()}>
        Join room <ArrowRight size={15} aria-hidden="true" />
      </button>
    </form>
  );
}
