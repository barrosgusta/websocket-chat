export default function Avatar({ name, online }: { name: string; online?: boolean }) {
  const initial = [...name][0] ?? "?";
  const tone = (initial.toLowerCase().codePointAt(0) ?? 0) % 4;

  return (
    <span className={`avatar${online ? " avatar--online" : ""}`} data-tone={tone} aria-hidden="true">
      {initial.toUpperCase()}
    </span>
  );
}
