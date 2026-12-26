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
  const spinner = (
    <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
  );
  return (
    <dialog
      className="loading-window"
      ref={ref}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
    >
      <span className="sr-only" role="status">
        {label} · {title}
      </span>
      {onCancel ? (
        <button aria-label="Cancel" onClick={onCancel}>
          {spinner}
        </button>
      ) : (
        spinner
      )}
    </dialog>
  );
}
