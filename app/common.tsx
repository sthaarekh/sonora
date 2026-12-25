import { Music2 } from "lucide-react";
import { Track } from "../lib/types";
export async function api<T>(
  route: string,
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const result = await fetch("/api/" + route, {
    signal,
    ...(data !== undefined
      ? {
          method: "POST",
          body: data instanceof File ? data : JSON.stringify(data),
        }
      : {}),
  });
  const value = await result.json();
  if (!result.ok) throw Error(value.error || "Please retry.");
  return value;
}
export const media = (t: Track, part = "out") =>
  t.progressive && part === "jpg"
    ? "https://i.ytimg.com/vi/" + t.youtube + "/mqdefault.jpg"
    : (t.temporary ? "/api/listening/" : "/api/media/") +
      (t.streamId || t.id) +
      "/" +
      part;
export function Art({ t }: { t: Track }) {
  return t.cover ? (
    <img className="art" alt="" src={media(t, "jpg")} />
  ) : (
    <span className="art">
      <Music2 />
    </span>
  );
}
export function Mark() {
  return (
    <svg viewBox="0 0 36 36" width="34" aria-hidden>
      <rect width="36" height="36" rx="10" fill="var(--red)" />
      {[7, 16, 24, 13, 6].map((h, i) => (
        <path
          key={i}
          d={"M" + (8 + i * 5) + " " + (18 - h / 2) + "v" + h}
          stroke="white"
          strokeWidth="3"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
export function Upload({
  onFile,
  children,
  art = false,
}: {
  onFile: (file: File) => void;
  children: React.ReactNode;
  art?: boolean;
}) {
  return (
    <label className="upload">
      {children}
      <input
        type="file"
        accept={art ? "image/jpeg,image/png,image/webp" : "audio/*,video/*"}
        onChange={(e) => {
          if (e.target.files?.[0]) onFile(e.target.files[0]);
          e.target.value = "";
        }}
      />
    </label>
  );
}
