import { useEffect, useRef, useState } from "react";
import { useChatStore } from "../store/useChatStore";
import type { Message } from "../types";

type Outgoing =
  | { type: "MESSAGE"; text: string }
  | { type: "TYPING_START" }
  | { type: "TYPING_STOP" };

type Incoming =
  | { type: "NAME_ACCEPTED" }
  | { type: "NAME_REJECTED"; reason: string }
  | { type: "USER_LIST"; users?: string[] }
  | { type: "TYPING"; typing?: string[] }
  | { type: "MESSAGE"; message: Message };

type Connection = "idle" | "connecting" | "connected" | "reconnecting";

export function useChatWebSocket(wsUrl: string) {
  const socketRef = useRef<WebSocket | null>(null);
  const name = useChatStore((state) => state.user?.name);
  const [connection, setConnection] = useState<Connection>("idle");

  useEffect(() => {
    if (!name) return;

    const { setUser, setError, setUsers, setTypingUsers, addMessage } =
      useChatStore.getState();
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let retryDelay = 1000;

    function connect() {
      if (!active) return;
      const socket = new WebSocket(wsUrl);
      socketRef.current = socket;

      socket.onopen = () => {
        if (active) socket.send(JSON.stringify({ type: "SET_NAME", name }));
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
            retryDelay = 1000;
            setConnection("connected");
            setError(null);
            break;
          case "NAME_REJECTED":
            active = false;
            setError(data.reason);
            setUser(null);
            socket.close();
            break;
          case "USER_LIST":
            setUsers((data.users ?? []).map((name) => ({ name })));
            break;
          case "MESSAGE":
            addMessage(data.message);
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
        setConnection("reconnecting");
        retry = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8000);
      };
    }

    setConnection("connecting");
    connect();
    return () => {
      active = false;
      clearTimeout(retry);
      socketRef.current?.close();
      socketRef.current = null;
      setUsers([]);
      setTypingUsers([]);
    };
  }, [name, wsUrl]);

  function send(msg: Outgoing) {
    const socket = socketRef.current;
    if (connection === "connected" && socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
    }
  }

  return { send, connection: name ? connection : "idle" };
}
