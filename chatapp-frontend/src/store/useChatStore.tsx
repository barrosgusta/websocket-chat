import { create } from "zustand";
import type { Message } from "../types";

type User = { name: string };

interface ChatState {
  user: User | null;
  users: User[];
  messages: Message[];
  typingUsers: string[];
  error: string | null;
  join: (name: string) => void;
  leave: () => void;
  rejectName: (reason: string) => void;
  setUsers: (users: User[]) => void;
  addMessage: (message: Message) => void;
  mergeMessages: (messages: Message[]) => void;
  setTypingUsers: (names: string[]) => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  user: null,
  users: [],
  messages: [],
  typingUsers: [],
  error: null,
  join: (name) => set({ user: { name }, error: null }),
  leave: () => set({ user: null, users: [], typingUsers: [], error: null }),
  rejectName: (reason) => set({ user: null, users: [], typingUsers: [], error: reason }),
  setUsers: (users) => set({ users }),
  addMessage: (message) => get().mergeMessages([message]),
  mergeMessages: (incoming) =>
    set((state) => {
      const byId = new Map(state.messages.map((message) => [message.id, message]));
      for (const message of incoming) {
        if (!byId.has(message.id)) byId.set(message.id, message);
      }
      if (byId.size === state.messages.length) return state;
      const messages = [...byId.values()];
      messages.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      return { messages };
    }),
  setTypingUsers: (names) => set({ typingUsers: names }),
}));
