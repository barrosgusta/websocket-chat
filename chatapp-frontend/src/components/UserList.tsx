import { useChatStore } from "../store/useChatStore";
import Avatar from "./Avatar";

export default function UserList({ connected }: { connected: boolean }) {
  const users = useChatStore((state) => state.users);
  const current = useChatStore((state) => state.user)?.name;

  if (!users.length) {
    return <p className="empty-presence">{connected ? "Checking who’s online…" : "Join to see who’s online."}</p>;
  }

  return (
    <ul className="member-list">
      {users.map(({ name }) => (
        <li key={name}>
          <Avatar name={name} online />
          <span className="member-name">{name}</span>
          {name === current && <span className="member-self">You</span>}
        </li>
      ))}
    </ul>
  );
}
