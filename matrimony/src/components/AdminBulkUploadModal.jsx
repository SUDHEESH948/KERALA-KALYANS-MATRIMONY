import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, ImageUp, X } from "lucide-react";
import { API_BASE } from "../config/api";

const fields = [
  ["name", "Name", "name", true],
  ["age", "Age", "age", true],
  ["phone", "Mobile number", "contact", true],
  ["height", "Height", "height"],
  ["fatherName", "Father's name", "father_name"],
  ["education", "Education", "education"],
  ["religion", "Religion", "religion"],
  ["caste", "Caste", "caste"],
  ["star", "Birth star", "star"],
  ["district", "District", "district"],
];

const MARRIAGE_STATUS_OPTIONS = [
  "Never Married",
  "Divorced",
  "Widowed",
  "Awaiting Divorce",
  "Separated",
  "Second Marriage",
];

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BULK_FILES = 5;
const defaultCrop = { left: 0, top: 32, right: 30, bottom: 73 };
const MAX_STORED_PHOTO_BYTES = 1_000_000;
const MAX_UPLOAD_CARD_BYTES = 1_000_000;
const MAX_RAW_SELECT_BYTES = 15_000_000;
const BULK_EXTRACTION_TIMEOUT_MS = 90_000;

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Image compression failed."))),
      mimeType,
      quality
    );
  });
}

async function compressCardForOcr(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();

    const maxDim = Math.max(image.naturalWidth, image.naturalHeight);
    if (file.size <= MAX_UPLOAD_CARD_BYTES && maxDim <= 1600) {
      return file;
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Image compression is unavailable in this browser.");

    for (const targetEdge of [1600, 1280, 1024]) {
      const scale = Math.min(1, targetEdge / maxDim);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.9, 0.82, 0.74, 0.65, 0.55]) {
        const blob = await canvasToBlob(canvas, "image/jpeg", quality);
        if (blob.size <= MAX_UPLOAD_CARD_BYTES) {
          return new File([blob], "card.jpg", { type: "image/jpeg" });
        }
      }
    }
    throw new Error(`Unable to compress ${file.name} below 1 MB.`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function parseJsonResponse(text, status) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    if (status === 504) {
      throw new Error(
        "The server timed out (HTTP 504). The OCR service may be waking up or busy — please retry."
      );
    }
    throw new Error(
      `Unexpected server response (HTTP ${status}). Check that the backend API and OCR service are reachable.`
    );
  }
}

function postCardExtract({ url, token, formData, timeoutMs, onUploadComplete, onRegisterRequest }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onRegisterRequest(xhr);
    xhr.open("POST", url);
    xhr.timeout = timeoutMs;
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onload = () => {
      onUploadComplete();
    };

    xhr.onload = () => {
      try {
        const result = parseJsonResponse(xhr.responseText, xhr.status);
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error(result.error || "Unable to process the candidate card(s)."));
          return;
        }
        resolve(result);
      } catch (err) {
        reject(err);
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while extracting candidate details. Please retry."));
    };

    xhr.ontimeout = () => {
      const secs = Math.round(timeoutMs / 1000);
      reject(new Error(`Extraction timed out after ${secs} seconds. Please retry or enter details manually.`));
    };

    xhr.onabort = () => {
      const abortErr = new Error("Extraction cancelled.");
      abortErr.name = "AbortError";
      reject(abortErr);
    };

    xhr.send(formData);
  });
}

async function compressPhotoForSave(photo) {
  if (photo.startsWith("data:image/webp;base64,") && photo.length <= MAX_STORED_PHOTO_BYTES) {
    return photo;
  }

  const image = new Image();
  image.src = photo;
  await image.decode();

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Photo compression is unavailable in this browser.");

  for (const edge of [1200, 960, 720, 480, 320, 192]) {
    const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.72, 0.58, 0.42]) {
      const webp = canvas.toDataURL("image/webp", quality);
      if (webp.startsWith("data:image/webp;base64,") && webp.length <= MAX_STORED_PHOTO_BYTES) {
        return webp;
      }
    }
  }
  throw new Error("Unable to compress the photo as WebP within 1 MB.");
}

function CardPhotoEditor({ file, initialCrop, onApply, onCancel }) {
  const imageRef = useRef(null);
  const [source, setSource] = useState("");
  const [crop, setCrop] = useState(initialCrop);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const { left, top, right, bottom } = crop;

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function applyCrop() {
    const image = imageRef.current;
    const x = Math.floor(image.naturalWidth * left / 100);
    const y = Math.floor(image.naturalHeight * top / 100);
    const width = Math.ceil(image.naturalWidth * right / 100) - x;
    const height = Math.ceil(image.naturalHeight * bottom / 100) - y;
    const scale = Math.min(1, 1200 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      setError("Photo adjustment is unavailable in this browser.");
      return;
    }

    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.72, 0.58, 0.42]) {
      const webp = canvas.toDataURL("image/webp", quality);
      if (webp.startsWith("data:image/webp;base64,") && webp.length <= MAX_STORED_PHOTO_BYTES) {
        onApply(webp, crop);
        return;
      }
    }
    setError("The cropped photo is too large. Select a smaller area.");
  }

  const edges = [
    ["left", "Left edge", 0, right - 1],
    ["right", "Right edge", left + 1, 100],
    ["top", "Top edge", 0, bottom - 1],
    ["bottom", "Bottom edge", top + 1, 100],
  ];

  return (
    <div className="space-y-3 rounded-xl border border-[var(--admin-border)] bg-slate-50 p-3">
      <p className="text-sm">Move the crop edges to frame the portrait.</p>
      {source && (
        <div className="flex justify-center overflow-hidden rounded-lg bg-slate-200">
          <div className="relative overflow-hidden">
            <img
              ref={imageRef}
              src={source}
              alt="Original card with the selected crop outlined"
              onLoad={() => setReady(true)}
              onError={() => setError("Unable to open the original card image.")}
              className="block h-auto max-h-80 max-w-full"
              style={{ width: "auto" }}
            />
            {ready && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute border-2 border-white ring-1 ring-black"
                style={{
                  inset: `${top}% ${100 - right}% ${100 - bottom}% ${left}%`,
                  boxShadow: "0 0 0 200vmax rgb(0 0 0 / 55%)",
                }}
              />
            )}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {edges.map(([key, label, min, max]) => (
          <label key={key} className="grid gap-1 text-sm">
            <span>{label} · {crop[key]}%</span>
            <input
              type="range"
              min={min}
              max={max}
              value={crop[key]}
              onChange={(event) => {
                setCrop({ ...crop, [key]: Number(event.target.value) });
                setError("");
              }}
              className="w-full accent-[var(--admin-gold-strong)]"
            />
          </label>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg border px-3 py-2 text-sm">Cancel crop</button>
        <button type="button" onClick={applyCrop} disabled={!ready} className="rounded-lg bg-[var(--admin-gold-strong)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          Apply crop
        </button>
      </div>
    </div>
  );
}

function buildEmptyDetails(extractedData = {}) {
  const status = MARRIAGE_STATUS_OPTIONS.includes(extractedData.marital_status)
    ? extractedData.marital_status
    : "Never Married";
  return {
    ...Object.fromEntries(fields.map(([key, , source]) => [key, extractedData[source] ?? ""])),
    additionalPhones: [],
    gender: "",
    maritalStatus: status,
  };
}

export default function AdminBulkUploadModal({ token, onClose, onImportSuccess }) {
  const titleId = useId();
  const [files, setFiles] = useState([]);
  const [cards, setCards] = useState([]);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const inFlightRef = useRef(false);
  const activeRequestRef = useRef(null);

  useEffect(() => {
    if (token) {
      fetch(`${API_BASE}/profiles/card-health`, {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    return () => {
      activeRequestRef.current?.abort();
    };
  }, [token]);

  function handleCancel() {
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    inFlightRef.current = false;
    setBusy(false);
    setStage("");
    onClose();
  }

  function selectFiles(fileList) {
    if (busy || !fileList?.length) return;
    const selected = Array.from(fileList);
    setFiles([]);
    setCards([]);
    setError("");

    if (selected.length > MAX_BULK_FILES) {
      setError(`Select at most ${MAX_BULK_FILES} images at a time.`);
      return;
    }

    for (const image of selected) {
      if (!ALLOWED_IMAGE_TYPES.has(image.type) || image.size > MAX_RAW_SELECT_BYTES) {
        setError("Select JPEG, PNG, or WEBP images up to 15 MB each.");
        return;
      }
    }
    setFiles(selected);
  }

  function updateCard(index, updater) {
    setCards((prev) =>
      prev.map((card, i) => (i === index ? (typeof updater === "function" ? updater(card) : { ...card, ...updater }) : card))
    );
  }

  async function runExtraction() {
    if (!files.length || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setError("");
    try {
      const nextCards = [];
      const total = files.length;

      for (let idx = 0; idx < total; idx += 1) {
        const file = files[idx];
        if (!inFlightRef.current) return;

        setStage(
          total > 1
            ? `Compressing card ${idx + 1} of ${total}...`
            : "Compressing image..."
        );
        const compressedFile = await compressCardForOcr(file);
        if (!inFlightRef.current) return;

        const form = new FormData();
        form.append("image", compressedFile, file.name || `card-${idx + 1}.jpg`);

        setStage(
          total > 1
            ? `Uploading card ${idx + 1} of ${total}...`
            : "Uploading image..."
        );

        try {
          const result = await postCardExtract({
            url: `${API_BASE}/profiles/card-extract`,
            token,
            formData: form,
            timeoutMs: BULK_EXTRACTION_TIMEOUT_MS,
            onUploadComplete: () =>
              setStage(
                total > 1
                  ? `Extracting card ${idx + 1} of ${total}...`
                  : "Extracting candidate details..."
              ),
            onRegisterRequest: (xhr) => {
              activeRequestRef.current = xhr;
            },
          });

          nextCards.push({
            id: `${idx}-${file.name}`,
            file,
            filename: file.name,
            details: buildEmptyDetails(result.data || {}),
            photo: result.photo?.base64
              ? `data:${result.photo.mimeType};base64,${result.photo.base64}`
              : "",
            crop: defaultCrop,
            adjustingPhoto: false,
            saved: false,
            saving: false,
            error: "",
          });
        } catch (cardErr) {
          if (cardErr?.name === "AbortError") throw cardErr;
          if (total === 1) throw cardErr;
          nextCards.push({
            id: `${idx}-${file.name}`,
            file,
            filename: file.name,
            details: buildEmptyDetails(),
            photo: "",
            crop: defaultCrop,
            adjustingPhoto: true,
            saved: false,
            saving: false,
            error: cardErr.message || "Extraction failed; enter details manually.",
          });
        }
      }

      setStage("Preparing preview...");
      setCards(nextCards);
    } catch (err) {
      if (err?.name !== "AbortError") {
        setError(err.message || "Unable to process the candidate card(s).");
      }
    } finally {
      activeRequestRef.current = null;
      inFlightRef.current = false;
      setBusy(false);
      setStage("");
    }
  }

  async function saveCard(index) {
    const card = cards[index];
    if (!card || card.saving || card.saved || card.adjustingPhoto || !card.photo) return;
    updateCard(index, { saving: true, error: "" });
    try {
      const compressedPhoto = await compressPhotoForSave(card.photo);
      const response = await fetch(`${API_BASE}/profiles/card-save`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...card.details, photo: compressedPhoto }),
      });
      const responseText = await response.text();
      const result = parseJsonResponse(responseText, response.status);
      if (!response.ok) throw new Error(result.error || "Unable to save the candidate card.");
      onImportSuccess();

      const allSaved = cards.every((c, i) => i === index || c.saved);
      if (allSaved) {
        onClose();
      } else {
        updateCard(index, { saving: false, saved: true, error: "" });
      }
    } catch (err) {
      updateCard(index, { saving: false, error: err.message || "Unable to save the candidate card." });
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (!files.length || inFlightRef.current) return;
    if (cards.length === 0) {
      await runExtraction();
      return;
    }
    if (cards.length === 1) {
      await saveCard(0);
    }
  }

  function enterDetailsManually() {
    if (!files.length) return;
    setError("");
    setCards(
      files.map((file, idx) => ({
        id: `${idx}-${file.name}`,
        file,
        filename: file.name,
        details: buildEmptyDetails(),
        photo: "",
        crop: defaultCrop,
        adjustingPhoto: idx === 0,
        saved: false,
        saving: false,
        error: "",
      }))
    );
  }

  const anyAdjusting = cards.some((c) => c.adjustingPhoto);
  const savedCount = cards.filter((c) => c.saved).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[var(--admin-border)] bg-white shadow-xl"
      >
        <header className="flex items-center justify-between border-b border-[var(--admin-border)] bg-[var(--admin-surface)] px-5 py-4">
          <h2 id={titleId} className="text-xl font-bold text-[var(--admin-gold-ink)]">
            Upload Candidate Card{files.length > 1 ? `s (${files.length})` : ""}
          </h2>
          <button type="button" aria-label="Close" onClick={handleCancel} className="rounded-lg p-2">
            <X size={20} />
          </button>
        </header>
        <form onSubmit={handleFormSubmit}>
          <fieldset disabled={busy} className="space-y-4 p-5">
            <label
              className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center focus-within:ring-2 focus-within:ring-amber-600"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                selectFiles(event.dataTransfer.files);
              }}
            >
              <ImageUp size={28} className="text-[var(--admin-gold-text)]" />
              <span className="break-all font-semibold">
                {files.length === 0
                  ? "Drop 1 to 5 card images or browse files"
                  : files.length === 1
                    ? files[0].name
                    : `${files.length} card images selected`}
              </span>
              <span className="text-sm text-slate-600">
                {files.length > 0
                  ? "Choose different images (max 5)"
                  : "JPEG, PNG, or WEBP · up to 5 images · automatically compressed to 1 MB"}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={(event) => {
                  selectFiles(event.target.files);
                  event.target.value = "";
                }}
              />
            </label>

            {cards.length > 0 && (
              <div className="space-y-5">
                {cards.length > 1 && (
                  <p className="text-sm font-medium text-slate-700">
                    Reviewed &amp; saved {savedCount} of {cards.length} profiles.
                  </p>
                )}
                {cards.map((card, index) => (
                  <div
                    key={card.id}
                    className={`space-y-4 rounded-xl border p-4 ${
                      card.saved ? "border-emerald-300 bg-emerald-50/40" : "border-[var(--admin-border)] bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="text-sm font-bold text-[var(--admin-gold-ink)]">
                        {cards.length > 1 ? `Card ${index + 1} of ${cards.length}: ` : ""}
                        {card.filename}
                      </span>
                      {card.saved && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 size={14} /> Saved
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-4">
                      {card.photo && (
                        <img
                          src={card.photo}
                          alt={`Cropped portrait for ${card.filename}`}
                          className="h-28 w-24 rounded-lg border object-contain"
                        />
                      )}
                      <div className="space-y-2">
                        <p className="text-sm text-slate-700">
                          {card.photo
                            ? "Review the photo and candidate details before saving."
                            : "Crop the candidate portrait and fill in the required details."}
                        </p>
                        {!card.adjustingPhoto && !card.saved && (
                          <button
                            type="button"
                            onClick={() => updateCard(index, { adjustingPhoto: true })}
                            className="rounded-lg border border-[var(--admin-border)] px-3 py-2 text-sm font-semibold text-[var(--admin-gold-text)]"
                          >
                            {card.photo ? "Adjust photo" : "Crop photo"}
                          </button>
                        )}
                      </div>
                    </div>

                    {card.adjustingPhoto && (
                      <CardPhotoEditor
                        file={card.file}
                        initialCrop={card.crop}
                        onCancel={() => updateCard(index, { adjustingPhoto: false })}
                        onApply={(webp, appliedCrop) =>
                          updateCard(index, { photo: webp, crop: appliedCrop, adjustingPhoto: false })
                        }
                      />
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      {fields.map(([key, label, , required]) => (
                        <label key={key} className="grid gap-1 text-sm font-medium">
                          {label}{required && " *"}
                          <input
                            type="text"
                            inputMode={key === "age" ? "numeric" : key === "phone" ? "tel" : undefined}
                            required={cards.length === 1 && required}
                            disabled={card.saved || card.saving}
                            maxLength={key === "name" ? 150 : 200}
                            value={card.details[key]}
                            onChange={(event) =>
                              updateCard(index, (prev) => ({
                                ...prev,
                                details: { ...prev.details, [key]: event.target.value },
                              }))
                            }
                            className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"
                          />
                        </label>
                      ))}
                      <label className="grid gap-1 text-sm font-medium">
                        Gender *
                        <select
                          required={cards.length === 1}
                          disabled={card.saved || card.saving}
                          value={card.details.gender}
                          onChange={(event) =>
                            updateCard(index, (prev) => ({
                              ...prev,
                              details: { ...prev.details, gender: event.target.value },
                            }))
                          }
                          className="rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"
                        >
                          <option value="">Select gender</option>
                          <option>Bride</option>
                          <option>Groom</option>
                          <option>Other</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm font-medium">
                        Marriage Status
                        <select
                          disabled={card.saved || card.saving}
                          value={card.details.maritalStatus}
                          onChange={(event) =>
                            updateCard(index, (prev) => ({
                              ...prev,
                              details: { ...prev.details, maritalStatus: event.target.value },
                            }))
                          }
                          className="rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"
                        >
                          {MARRIAGE_STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-slate-700">
                          Additional Mobile Numbers
                        </span>
                        {!card.saved && !card.saving && (card.details.additionalPhones?.length || 0) < 5 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCard(index, (prev) => ({
                                ...prev,
                                details: {
                                  ...prev.details,
                                  additionalPhones: [...(prev.details.additionalPhones || []), ""],
                                },
                              }))
                            }
                            className="text-xs font-semibold text-[var(--admin-gold-text)] hover:underline"
                          >
                            + Add Number
                          </button>
                        )}
                      </div>
                      {(card.details.additionalPhones || []).map((extraPhone, pIdx) => (
                        <div key={pIdx} className="flex items-center gap-2">
                          <input
                            type="tel"
                            inputMode="tel"
                            disabled={card.saved || card.saving}
                            value={extraPhone}
                            placeholder={`Alternate mobile ${pIdx + 1}`}
                            onChange={(event) =>
                              updateCard(index, (prev) => ({
                                ...prev,
                                details: {
                                  ...prev.details,
                                  additionalPhones: (prev.details.additionalPhones || []).map((val, i) =>
                                    i === pIdx ? event.target.value : val
                                  ),
                                },
                              }))
                            }
                            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
                          />
                          {!card.saved && !card.saving && (
                            <button
                              type="button"
                              onClick={() =>
                                updateCard(index, (prev) => ({
                                  ...prev,
                                  details: {
                                    ...prev.details,
                                    additionalPhones: (prev.details.additionalPhones || []).filter(
                                      (_, i) => i !== pIdx
                                    ),
                                  },
                                }))
                              }
                              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                              aria-label={`Remove alternate mobile ${pIdx + 1}`}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {card.error && (
                      <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                        {card.error}
                      </p>
                    )}

                    {cards.length > 1 && !card.saved && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={card.saving || card.adjustingPhoto || !card.photo}
                          onClick={() => saveCard(index)}
                          className="rounded-lg bg-[var(--admin-gold-strong)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {card.saving ? "Saving..." : "Approve & Save"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {busy && stage && (
              <p role="status" aria-live="polite" className="rounded-lg bg-slate-50 p-3 text-sm font-medium text-slate-700">
                {stage}
              </p>
            )}
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
          </fieldset>

          <footer className="flex flex-wrap justify-end gap-2 border-t border-[var(--admin-border)] p-4">
            <button type="button" onClick={handleCancel} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">
              {cards.length > 1 && savedCount > 0 ? "Done" : "Cancel"}
            </button>
            {files.length > 0 && cards.length === 0 && (
              <button type="button" onClick={enterDetailsManually} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">
                Enter details manually
              </button>
            )}
            {files.length > 0 && cards.length === 0 && error && !busy && (
              <button type="button" onClick={runExtraction} className="rounded-lg bg-[var(--admin-gold-strong)] px-4 py-2 text-sm font-semibold text-white">
                Retry
              </button>
            )}
            {cards.length === 0 && (!error || busy) && (
              <button type="submit" disabled={!files.length || busy} className="rounded-lg bg-[var(--admin-gold-strong)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? (stage || "Extracting...") : `Extract Details${files.length > 1 ? ` (${files.length})` : ""}`}
              </button>
            )}
            {cards.length === 1 && !cards[0].saved && (
              <button type="submit" disabled={busy || anyAdjusting || cards[0].saving || !cards[0].photo} className="rounded-lg bg-[var(--admin-gold-strong)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {cards[0].saving ? "Saving..." : "Approve & Save"}
              </button>
            )}
          </footer>
        </form>
      </section>
    </div>
  );
}
