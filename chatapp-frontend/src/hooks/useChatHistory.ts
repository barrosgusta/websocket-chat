import { useCallback, useEffect, useRef, useState } from "react";
import { useChatStore } from "../store/useChatStore";
import type { Message } from "../types";

const historyUrl = import.meta.env.VITE_CHAT_SERVICE_URL || "http://localhost:8081";

export function useChatHistory() {
  const [historyStatus, setHistoryStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const pending = useRef<AbortController | null>(null);

  const refreshHistory = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    return fetch(`${historyUrl}/history`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("History request failed");
        const messages: Message[] = await response.json();
        if (controller.signal.aborted) return;
        useChatStore.getState().mergeMessages(messages);
        setHistoryStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryStatus("unavailable");
      })
      .finally(() => {
        if (pending.current === controller) pending.current = null;
      });
  }, []);

  useEffect(() => {
    void refreshHistory();
    return () => pending.current?.abort();
  }, [refreshHistory]);

  return { historyStatus, refreshHistory };
}
