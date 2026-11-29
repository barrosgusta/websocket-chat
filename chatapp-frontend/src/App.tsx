import ChatRoom from "./components/ChatRoom";

export default function App() {
  return (
    <main className="workspace">
      <a className="skip-link" href="#messages">Skip to messages</a>
      <ChatRoom />
    </main>
  );
}
