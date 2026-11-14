import { useEffect, useState } from "react";
import NameInput from "./components/NameInput";
import ChatRoom from "./components/ChatRoom";
import { Card } from "./components/ui/card";
import { ThemeProvider } from "./components/ThemeProvider";
import { useChatStore } from "./store/useChatStore";
import type { Message } from "./types";

const historyUrl = import.meta.env.VITE_CHAT_SERVICE_URL || "http://localhost:8081";

export default function App() {
  const user = useChatStore((state) => state.user);
  const [historyError, setHistoryError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${historyUrl}/history`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("History request failed");
        return response.json() as Promise<Message[]>;
      })
      .then((messages) => messages?.forEach(useChatStore.getState().addMessage))
      .catch(() => {
        if (!controller.signal.aborted) setHistoryError(true);
      });
    return () => controller.abort();
  }, []);

  return (
    <ThemeProvider defaultTheme="system" storageKey="vite-ui-theme">
      <main className="min-h-screen px-3 py-4 xl:px-40 xl:py-10 flex items-center justify-center">
        <Card className="w-full max-w-3xl p-4">
          <h1 className="text-xl font-semibold">ChatApp</h1>
          {historyError && <p role="status">History is temporarily unavailable.</p>}
          {!user && <NameInput />}
          <ChatRoom />
        </Card>
      </main>
    </ThemeProvider>
  );
}
