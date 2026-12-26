import { api } from "./common";

export async function macDownload(
  id: string,
  format: "mp3" | "mp4",
  title: string,
  signal: AbortSignal,
) {
  const { ticket } = await api<{ ticket: string }>(
    "mac-ticket",
    { id, format },
    signal,
  );
  const response = await fetch("http://127.0.0.1:48931/download", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticket }),
    credentials: "omit",
    redirect: "error",
    signal,
  }).catch(() => {
    throw Error(
      "Start the Sonora Mac helper on this Mac and allow local network access in your browser.",
    );
  });
  if (!response.ok) throw Error((await response.text()).slice(0, 180));
  if (
    response.headers.get("Content-Type") !==
    (format === "mp3" ? "audio/mpeg" : "video/mp4")
  )
    throw Error("Unexpected file format from Mac helper.");
  const blob = await response.blob();
  signal.throwIfAborted();
  if (
    !blob.size ||
    blob.size !== Number(response.headers.get("content-length"))
  )
    throw Error("Incomplete file. Retry the download.");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download =
    (title || id).replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 140) +
    "." +
    format;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
