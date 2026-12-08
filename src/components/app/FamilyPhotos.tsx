"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

type PhotoScope = "family" | "member";

export function PhotoAvatar({
  src,
  alt,
  initials,
  className = "h-10 w-10 text-[14px]",
}: {
  src: string | null;
  alt: string;
  initials: string;
  className?: string;
}) {
  const base = "inline-flex items-center justify-center rounded-full border border-line bg-brand-soft text-brand font-semibold overflow-hidden object-cover";
  return src ? (
    // The authenticated route must be requested directly by the browser so its session cookie is sent.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" className={`${base} ${className}`} />
  ) : (
    <span aria-label={alt} role="img" className={`${base} ${className}`}>{initials || "?"}</span>
  );
}

export function PhotoEditor({
  scope,
  id,
  label,
  photoUrl,
  initials,
  compact = false,
}: {
  scope: PhotoScope;
  id: string;
  label: string;
  photoUrl: string | null;
  initials: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [currentUrl, setCurrentUrl] = React.useState(photoUrl);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCurrentUrl(photoUrl);
    setPreviewUrl(null);
  }, [photoUrl]);

  React.useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  async function upload(file: File) {
    setError(null);
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("Choose a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("The photo must be 5 MB or smaller.");
      return;
    }
    setPreviewUrl(URL.createObjectURL(file));
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(`/api/photos/${scope}/${id}`, { method: "POST", body });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error?.message ?? "The photo could not be uploaded. Try again.");
      }
      setCurrentUrl(`/api/photos/${scope}/${id}?v=${Date.now()}`);
      setPreviewUrl(null);
      router.refresh();
    } catch (e) {
      setPreviewUrl(null);
      setError(e instanceof Error ? e.message : "The photo could not be uploaded. Try again.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function remove() {
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/photos/${scope}/${id}`, { method: "DELETE" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error?.message ?? "The photo could not be removed. Try again.");
      }
      setCurrentUrl(null);
      setPreviewUrl(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The photo could not be removed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const displayedUrl = previewUrl ?? currentUrl;

  return (
    <div className={compact ? "flex items-center gap-3" : "flex items-start gap-4"}>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={`Change ${label}`}
        className="rounded-full focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2 disabled:opacity-60"
      >
        <PhotoAvatar src={displayedUrl} alt={label} initials={initials} className={compact ? "h-14 w-14 text-[18px]" : "h-16 w-16 text-[20px]"} />
      </button>
      <div className="min-w-0">
        {!compact && <p className="text-[14.5px] font-medium">{label}</p>}
        {!compact && <p className="text-[13px] text-ink-3 mt-0.5">JPEG, PNG or WebP · up to 5 MB</p>}
        <div className="flex items-center gap-2 flex-wrap mt-1.5">
          <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="inline-flex items-center justify-center rounded-md border border-line-strong px-3 h-8 text-[13px] font-medium text-ink-2 hover:bg-warm disabled:opacity-50">
            {busy ? "Saving…" : displayedUrl ? "Change photo" : "Add photo"}
          </button>
          {displayedUrl && (
            <button type="button" onClick={remove} disabled={busy} className="h-8 px-2 text-[13px] text-ink-3 hover:text-spend disabled:opacity-50">
              Remove
            </button>
          )}
        </div>
        {error && <p className="text-[13px] text-spend mt-2" role="alert">{error}</p>}
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-label={`Select ${label}`}
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) {
              const preview = URL.createObjectURL(file);
              setPreviewUrl(preview);
              void upload(file);
            }
          }}
        />
      </div>
    </div>
  );
}
