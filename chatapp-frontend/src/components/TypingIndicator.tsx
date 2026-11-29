import { useChatStore } from "../store/useChatStore";

export default function TypingIndicator() {
  const typingUsers = useChatStore((state) => state.typingUsers);
  const current = useChatStore((state) => state.user)?.name;
  const othersTyping = typingUsers.filter((name) => name !== current);

  return (
    <p className="typing" role="status">
      {!!othersTyping.length && (
        <>{othersTyping.join(", ")} {othersTyping.length === 1 ? "is" : "are"} typing…</>
      )}
    </p>
  );
}
