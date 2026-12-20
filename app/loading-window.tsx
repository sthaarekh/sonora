import { useEffect, useRef } from "react";
import { LoaderCircle } from "lucide-react";

export default function LoadingWindow({
  title,
  label = "Loading audio",
  onCancel,
}: {
  title: string;
  label?: string;
  onCancel?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="loading-window panel"
      ref={ref}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
    >
      <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
      <h2 role="status">{label}</h2>
      <p>{title}</p>
      {onCancel && <button onClick={onCancel}>Cancel</button>}
    </dialog>
  );
}
