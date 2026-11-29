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
  setTypingUsers: (names: string[]) => void;
}

export const useChatStore = create<ChatState>((set) => ({
  user: null,
  users: [],
  messages: [],
  typingUsers: [],
  error: null,
  join: (name) => set({ user: { name }, error: null }),
  leave: () => set({ user: null, users: [], typingUsers: [], error: null }),
  rejectName: (reason) => set({ user: null, users: [], typingUsers: [], error: reason }),
  setUsers: (users) => set({ users }),
  addMessage: (message) =>
    set((state) => {
      if (state.messages.some(({ id }) => id === message.id)) return state;
      const messages = [...state.messages, message];
      messages.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      return { messages };
    }),
  setTypingUsers: (names) => set({ typingUsers: names }),
}));
