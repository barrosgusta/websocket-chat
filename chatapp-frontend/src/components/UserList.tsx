import { useChatStore } from "../store/useChatStore";

export default function UserList({ connected }: { connected: boolean }) {
  const users = useChatStore((state) => state.users);
  const current = useChatStore((state) => state.user)?.name;

  if (!users.length) {
    return <p className="empty-presence">{connected ? "Waiting for presence…" : "Join the room to see who's online."}</p>;
  }

  return (
    <ul className="member-list">
      {users.map(({ name }) => (
        <li key={name}>
          <span className="avatar avatar--online" aria-hidden="true">{[...name][0]?.toUpperCase()}</span>
          <span className="member-name">{name}</span>
          {name === current && <span className="member-self">You</span>}
        </li>
      ))}
    </ul>
  );
}
