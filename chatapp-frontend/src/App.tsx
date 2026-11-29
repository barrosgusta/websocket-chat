import { MessagesSquare } from "lucide-react";
import ChatRoom from "./components/ChatRoom";

export default function App() {
  return (
    <main className="workspace">
      <header className="workspace-header">
        <div className="brand-icon"><MessagesSquare size={21} aria-hidden="true" /></div>
        <h1>ChatApp</h1>
      </header>
      <ChatRoom />
    </main>
  );
}
