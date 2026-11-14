import { MessagesSquare } from "lucide-react";
import { useEffect, useState } from "react";
import ChatRoom from "./components/ChatRoom";
import { useChatStore } from "./store/useChatStore";
import type { Message } from "./types";

const historyUrl = import.meta.env.VITE_CHAT_SERVICE_URL || "http://localhost:8081";

export default function App() {
  const [historyStatus, setHistoryStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${historyUrl}/history`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("History request failed");
        return response.json() as Promise<Message[]>;
      })
      .then((messages) => {
        if (!controller.signal.aborted) {
          messages?.forEach(useChatStore.getState().addMessage);
          setHistoryStatus("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryStatus("unavailable");
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="workspace">
      <header className="workspace-header">
        <div className="brand-icon"><MessagesSquare size={21} aria-hidden="true" /></div>
        <h1>ChatApp</h1>
      </header>
      <ChatRoom historyStatus={historyStatus} />
    </main>
  );
}
