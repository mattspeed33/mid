"use client";

import { useRef, useState, useTransition } from "react";
import {
  generateDescription,
  getProperty,
  importFromFurnishedFinder,
  updateProperty,
} from "@/actions/properties";
import {
  deletePropertyPhoto,
  listPropertyPhotos,
  reorderPropertyPhotos,
  uploadPropertyPhoto,
} from "@/actions/property-photos";
import type { Property, PropertyPhoto } from "@/lib/types";

export function PropertyListingEditor({
  property,
  initialPhotos,
}: {
  property: Property;
  initialPhotos: PropertyPhoto[];
}) {
  const id = property.id;
  const [photos, setPhotos] = useState<PropertyPhoto[]>(initialPhotos);
  const [headline, setHeadline] = useState(property.headline ?? "");
  const [description, setDescription] = useState(property.description ?? "");
  const [amenities, setAmenities] = useState<string[]>(property.amenities ?? []);
  const [amenityDraft, setAmenityDraft] = useState("");
  const [ffUrl, setFfUrl] = useState(property.furnishedfinder_url ?? "");
  const [pasted, setPasted] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "upload" | "generate" | "import">(null);
  const [, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  async function reloadPhotos() {
    setPhotos(await listPropertyPhotos(id));
  }
  async function reloadFields() {
    const p = await getProperty(id);
    if (p) {
      setHeadline(p.headline ?? "");
      setDescription(p.description ?? "");
      setAmenities(p.amenities ?? []);
    }
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy("upload");
    setToast(null);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        const r = await uploadPropertyPhoto(id, fd);
        if (!r.ok) setToast(r.error ?? "Upload failed.");
      }
      await reloadPhotos();
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function removePhoto(photoId: string) {
    startTransition(async () => {
      await deletePropertyPhoto(photoId);
      await reloadPhotos();
    });
  }

  function move(index: number, dir: -1 | 1) {
    const next = [...photos];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    setPhotos(next);
    startTransition(() =>
      reorderPropertyPhotos(
        id,
        next.map((p) => p.id),
      ),
    );
  }

  function generate() {
    setBusy("generate");
    setToast(null);
    startTransition(async () => {
      const r = await generateDescription(id, { pastedText: pasted || null });
      if (!r.ok) setToast(r.error ?? "Couldn't generate.");
      else await reloadFields();
      setBusy(null);
    });
  }

  function importFf() {
    setBusy("import");
    setToast(null);
    startTransition(async () => {
      const r = await importFromFurnishedFinder(id, ffUrl);
      if (!r.ok) setToast(r.error ?? "Import failed.");
      else {
        await Promise.all([reloadPhotos(), reloadFields()]);
        setToast(
          r.photos ? `Imported — added ${r.photos} photo(s).` : "Imported listing details.",
        );
      }
      setBusy(null);
    });
  }

  function saveField(key: "headline" | "description", value: string) {
    updateProperty(id, { [key]: value.trim() || null }).catch(() =>
      setToast("Couldn't save — check your connection."),
    );
  }
  function commitAmenities(next: string[]) {
    setAmenities(next);
    updateProperty(id, { amenities: next }).catch(() =>
      setToast("Couldn't save amenities."),
    );
  }
  function addAmenity() {
    const v = amenityDraft.trim();
    if (!v || amenities.includes(v)) return setAmenityDraft("");
    commitAmenities([...amenities, v]);
    setAmenityDraft("");
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Photos */}
      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-ink">Photos</h2>
          <span className="text-[12px] text-faint">First photo is the cover.</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p, i) => (
            <div
              key={p.id}
              className="group relative aspect-[4/3] overflow-hidden rounded-md border border-line bg-app"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" className="h-full w-full object-cover" />
              {i === 0 && (
                <span className="absolute left-1.5 top-1.5 rounded-[6px] bg-ink/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  Cover
                </span>
              )}
              <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between opacity-0 transition-opacity group-hover:opacity-100">
                <div className="flex gap-1">
                  <button
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    className="rounded bg-white/90 px-1.5 text-[12px] text-ink shadow disabled:opacity-30"
                    aria-label="Move left"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => move(i, 1)}
                    disabled={i === photos.length - 1}
                    className="rounded bg-white/90 px-1.5 text-[12px] text-ink shadow disabled:opacity-30"
                    aria-label="Move right"
                  >
                    ↓
                  </button>
                </div>
                <button
                  onClick={() => removePhoto(p.id)}
                  className="rounded bg-white/90 px-1.5 text-[12px] font-semibold text-expense shadow"
                  aria-label="Delete photo"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
          <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line-strong bg-app text-[12px] text-muted transition-colors hover:border-accent hover:text-ink">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => onFiles(e.target.files)}
            />
            <span className="text-[18px]">＋</span>
            {busy === "upload" ? "Uploading…" : "Add photos"}
          </label>
        </div>
      </section>

      {/* AI tools */}
      <section className="card p-4">
        <h2 className="mb-1 text-[13px] font-semibold text-ink">
          Generate the listing
        </h2>
        <p className="mb-3 text-[12px] text-muted">
          AI writes the description from your photos and property details. Optionally
          paste your existing FurnishedFinder text below, or try importing by URL.
        </p>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={ffUrl}
            onChange={(e) => setFfUrl(e.target.value)}
            placeholder="https://www.furnishedfinder.com/property/…"
            className="flex-1 rounded-md border border-line bg-app px-2.5 py-2 text-[13px] text-ink outline-none focus:border-accent"
          />
          <button
            onClick={importFf}
            disabled={busy !== null || !ffUrl.trim()}
            className="btn btn-secondary disabled:opacity-50"
          >
            {busy === "import" ? "Importing…" : "Import from FF"}
          </button>
        </div>
        <p className="mt-1 text-[11px] text-faint">
          FurnishedFinder often blocks automated imports — if it fails, upload photos and
          paste your listing text instead.
        </p>

        <textarea
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          rows={4}
          placeholder="(Optional) paste your FurnishedFinder listing text here…"
          className="mt-3 w-full resize-y rounded-md border border-line bg-app px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none focus:border-accent"
        />
        <button
          onClick={generate}
          disabled={busy !== null}
          className="btn btn-primary mt-2 disabled:opacity-50"
        >
          {busy === "generate" ? "Generating…" : "✦ Generate description"}
        </button>
      </section>

      {/* Listing content */}
      <section className="card p-4">
        <h2 className="mb-3 text-[13px] font-semibold text-ink">Listing content</h2>
        <label className="mb-1 block text-[12px] font-semibold text-muted">
          Headline
        </label>
        <input
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
          onBlur={() => saveField("headline", headline)}
          placeholder="A short, inviting tagline"
          className="mb-4 w-full rounded-md border border-line bg-app px-2.5 py-2 text-[13px] text-ink outline-none focus:border-accent"
        />

        <label className="mb-1 block text-[12px] font-semibold text-muted">
          Description
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => saveField("description", description)}
          rows={10}
          placeholder="Describe the space, the feel, the neighborhood…"
          className="mb-4 w-full resize-y rounded-md border border-line bg-app px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none focus:border-accent"
        />

        <label className="mb-1 block text-[12px] font-semibold text-muted">
          Amenities
        </label>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {amenities.map((a) => (
            <span
              key={a}
              className="inline-flex items-center gap-1.5 rounded-[7px] bg-surface-2 px-2.5 py-1 text-[12.5px] text-ink"
            >
              {a}
              <button
                onClick={() => commitAmenities(amenities.filter((x) => x !== a))}
                className="text-faint hover:text-expense"
                aria-label={`Remove ${a}`}
              >
                ✕
              </button>
            </span>
          ))}
          {amenities.length === 0 && (
            <span className="text-[12px] text-faint">No amenities yet.</span>
          )}
        </div>
        <input
          value={amenityDraft}
          onChange={(e) => setAmenityDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addAmenity();
            }
          }}
          onBlur={addAmenity}
          placeholder="Add an amenity and press Enter"
          className="w-full rounded-md border border-line bg-app px-2.5 py-2 text-[13px] text-ink outline-none focus:border-accent"
        />
      </section>

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-[13px] text-white shadow-pop">
          {toast}
          <button onClick={() => setToast(null)} className="ml-3 text-white/70">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
