import { useEffect, useRef, useState } from "react";
import { useChatStore } from "../store/useChatStore";
import type { Message } from "../types";

type Outgoing =
  | { type: "MESSAGE"; text: string }
  | { type: "LEAVE" }
  | { type: "TYPING_START" }
  | { type: "TYPING_STOP" };

type Incoming =
  | { type: "NAME_ACCEPTED" }
  | { type: "NAME_REJECTED"; reason: string }
  | { type: "USER_LIST"; users?: string[] }
  | { type: "TYPING"; typing?: string[] }
  | { type: "HISTORY"; history: Message[] }
  | { type: "MESSAGE"; message: Message };

type Connection = "idle" | "connecting" | "connected" | "reconnecting";

export function useChatWebSocket(wsUrl: string, refreshHistory: () => Promise<void>) {
  const socketRef = useRef<WebSocket | null>(null);
  const user = useChatStore((state) => state.user);
  const [session, setSession] = useState<{ user: typeof user; status: Connection }>();
  const connection = user ? (session?.user === user ? session.status : "connecting") : "idle";

  useEffect(() => {
    if (!user) return;
    const { name } = user;

    const { rejectName, setUsers, setTypingUsers, addMessage, mergeMessages } =
      useChatStore.getState();
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let retryDelay = 1000;
    let joined = false;

    function connect() {
      if (!active) return;
      const socket = new WebSocket(wsUrl);
      socketRef.current = socket;

      socket.onopen = () => {
        if (active) socket.send(JSON.stringify({ type: "SET_NAME", name, resume: joined }));
      };

      socket.onmessage = (event) => {
        if (!active) return;
        let data: Incoming;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (data.type) {
          case "NAME_ACCEPTED":
            joined = true;
            retryDelay = 1000;
            setSession({ user, status: "connected" });
            void refreshHistory();
            break;
          case "NAME_REJECTED":
            active = false;
            rejectName(data.reason);
            socket.close();
            break;
          case "USER_LIST":
            setUsers((data.users ?? []).map((name) => ({ name })));
            break;
          case "MESSAGE":
            addMessage(data.message);
            break;
          case "HISTORY":
            mergeMessages(data.history);
            break;
          case "TYPING":
            setTypingUsers(data.typing ?? []);
            break;
        }
      };

      socket.onclose = () => {
        if (!active) return;
        socketRef.current = null;
        setUsers([]);
        setTypingUsers([]);
        setSession({ user, status: "reconnecting" });
        retry = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8000);
      };
    }

    connect();
    return () => {
      active = false;
      clearTimeout(retry);
      socketRef.current?.close();
      socketRef.current = null;
      setUsers([]);
      setTypingUsers([]);
    };
  }, [user, wsUrl, refreshHistory]);

  function send(msg: Outgoing) {
    const socket = socketRef.current;
    if (connection === "connected" && socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  return { send, connection };
}
