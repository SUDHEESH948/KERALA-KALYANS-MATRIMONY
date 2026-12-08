import base64
from datetime import date
import io
import os
import re
from functools import lru_cache
from threading import Lock

import cv2
import easyocr
import numpy as np
import torch
from flask import Flask, jsonify, request
from PIL import Image, ImageOps
from werkzeug.exceptions import BadRequest, RequestEntityTooLarge


MAX_SINGLE_UPLOAD_BYTES = 1_000_000         # 1 MB per single image
MAX_BULK_TOTAL_BYTES = 5_000_000            # 5 MB total for max 5 images
MAX_BULK_FILES = 5                          # Maximum 5 images at a time
MAX_IMAGE_PIXELS = 16_000_000
MAX_PHOTO_BYTES = 1_000_000                 # 1 MB max encoded WebP photo
MAX_OCR_EDGE = 1200

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_BULK_TOTAL_BYTES + 64 * 1024
ocr_lock = Lock()


@lru_cache(maxsize=1)
def load_ocr():
    torch.set_num_threads(min(4, torch.get_num_threads()))
    return easyocr.Reader(["en"], gpu=False)


# Preload EasyOCR at startup to prevent timeout on the first request
if os.environ.get("OCR_PRELOAD", "true").lower() in {"1", "true", "yes"}:
    load_ocr()


def is_whatsapp_vertical_card(image: Image.Image) -> bool:
    width, height = image.size
    return height > width * 1.25


def preprocess_universal_image(image: Image.Image) -> np.ndarray:
    img = np.asarray(image)
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)

    # Invert dark backgrounds (e.g., WhatsApp dark mode green/black chat bubbles)
    if np.mean(gray) < 127:
        gray = cv2.bitwise_not(gray)

    height, width = gray.shape
    scale = min(1.5, MAX_OCR_EDGE / max(height, width))
    if scale != 1.0:
        gray = cv2.resize(
            gray,
            (max(1, round(width * scale)), max(1, round(height * scale))),
            interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR,
        )

    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(gray)


def merge_ocr_lines(results):
    boxes = []
    for bbox, text, confidence in results:
        x_min = min(point[0] for point in bbox)
        y_min = min(point[1] for point in bbox)
        y_max = max(point[1] for point in bbox)
        boxes.append({
            "x": x_min,
            "y": (y_min + y_max) / 2,
            "height": y_max - y_min,
            "text": text,
            "confidence": float(confidence),
        })
    if not boxes:
        return []

    boxes.sort(key=lambda item: item["y"])
    median_height = np.median([box["height"] for box in boxes])
    tolerance = max(8, median_height * 0.55)
    rows = []

    for box in boxes:
        matched = False
        for row in rows:
            if abs(row["y"] - box["y"]) <= tolerance:
                row["items"].append(box)
                row["y"] = np.mean([item["y"] for item in row["items"]])
                matched = True
                break
        if not matched:
            rows.append({"y": box["y"], "items": [box]})

    rows.sort(key=lambda row: row["y"])
    lines = []
    for row in rows:
        row["items"].sort(key=lambda item: item["x"])
        line = " ".join(item["text"] for item in row["items"])
        lines.append(line.strip())
    return lines


PATTERNS = {
    "father_name": r"^(?:father'?s?\s*name|father)\.?\b",
    "name": r"^(?:names?|candidate\s*name|groom\s*name|bride\s*name)\.?\b",
    "age": r"^(?:age|dob|date\s*of\s*birth)\.?\b",
    "star": r"^(?:star|birth\s*star|nakshatra|nakshathram)\.?\b",
    "education": r"^(?:education|qualification|edu|study)\.?\b",
    "height": r"^(?:height|hight|heigth)\.?\b",
    "religion": r"^(?:religion)\.?\b",
    "caste": r"^(?:caste|cast|community|sub\s*caste)\.?\b",
    "marital_status": r"^(?:marital\s*status|marriage\s*status|marriage\s*type|status)\.?\b",
    "contact": r"^(?:contact|phone|mobile|condact|ph|whatsapp|mob)\.?(?:\s+(?:number|no)\.?\b)?",
    "district": r"^(?:place\s*[/\\-]\s*district|district|dist|place|location|address)\.?\b",
}

DISTRICT_MAP = {
    "mlp": "Malappuram",
    "malapuram": "Malappuram",
    "malappuram": "Malappuram",
    "clt": "Kozhikode",
    "calicut": "Kozhikode",
    "kozhikode": "Kozhikode",
    "tvm": "Thiruvananthapuram",
    "trivandrum": "Thiruvananthapuram",
    "thiruvananthapuram": "Thiruvananthapuram",
    "tsr": "Thrissur",
    "trichur": "Thrissur",
    "thrissur": "Thrissur",
    "pkd": "Palakkad",
    "palghat": "Palakkad",
    "palakkad": "Palakkad",
    "alp": "Alappuzha",
    "alleppey": "Alappuzha",
    "alappuzha": "Alappuzha",
    "knr": "Kannur",
    "cannanore": "Kannur",
    "kannur": "Kannur",
    "ksd": "Kasaragod",
    "kasargod": "Kasaragod",
    "kasaragod": "Kasaragod",
    "wyd": "Wayanad",
    "wayanad": "Wayanad",
    "ekm": "Ernakulam",
    "ernakulam": "Ernakulam",
    "ktm": "Kottayam",
    "kottayam": "Kottayam",
    "idk": "Idukki",
    "idukki": "Idukki",
    "klm": "Kollam",
    "kollam": "Kollam",
    "pta": "Pathanamthitta",
    "pathanamthitta": "Pathanamthitta",
}

CASTE_TO_RELIGION = {
    "ezhava": "Hindu",
    "nair": "Hindu",
    "thiyya": "Hindu",
    "viswakarma": "Hindu",
    "pulaya": "Hindu",
    "roman catholic": "Christian",
    "latin catholic": "Christian",
    "jacobite": "Christian",
    "orthodox": "Christian",
    "marthoma": "Christian",
    "pentecost": "Christian",
    "rc": "Christian",
    "sunni": "Muslim",
    "mujahid": "Muslim",
    "mappila": "Muslim",
}


def normalize_district(value: str) -> str:
    value = value.strip(" :;,/-*.")
    parts = [p.strip() for p in re.split(r"[,/\\-]+", value) if p.strip()]
    if not parts:
        return ""
    if len(parts) == 1 and " " in parts[0]:
        head, tail = parts[0].split(None, 1)
        if head.lower() in DISTRICT_MAP:
            return f"{DISTRICT_MAP[head.lower()]}, {tail.title()}"
    first = DISTRICT_MAP.get(parts[0].lower(), parts[0].title())
    if len(parts) > 1:
        rest = ", ".join(p.title() for p in parts[1:])
        return f"{first}, {rest}"
    return first


def normalize_marital_status(value: str) -> str:
    low = value.lower()
    if "awaiting" in low:
        return "Awaiting Divorce"
    if "divorce" in low:
        return "Divorced"
    if "widow" in low:
        return "Widowed"
    if "separated" in low:
        return "Separated"
    if any(k in low for k in ["second", "2nd", "remarriage"]):
        return "Second Marriage"
    if any(k in low for k in ["first", "1st", "never", "unmarried", "single"]):
        return "Never Married"
    return ""


def parse_age_or_dob(value: str) -> str:
    year_match = re.search(r"\b(19[4-9]\d|200[0-8])\b", value)
    if year_match:
        birth_year = int(year_match.group(1))
        calc_age = date.today().year - birth_year
        if 18 <= calc_age <= 100:
            return str(calc_age)

    if not re.search(r"\d{1,2}[/\-\.]\d{1,2}", value):
        age_match = re.search(r"\b(1[89]|[2-9]\d)\b", value)
        if age_match:
            return age_match.group(1)
    return ""


def extract_primary_indian_mobile(value: str) -> str:
    matches = re.findall(r"(?:\+91[\-\s]?|0)?([6-9]\d{9})", value)
    if matches:
        return matches[0]
    compact = re.sub(r"[\s\-]", "", value)
    fallback = re.findall(r"(?:\+91|0)?([6-9]\d{9})", compact)
    return fallback[0] if fallback else ""


def clean_value(key: str, value: str) -> str:
    value = value.strip(" :;,/-*|.")
    value = re.sub(r"\s+", " ", value)

    if not value or set(value) <= {"*", "-", "."}:
        return ""

    if key == "age":
        return parse_age_or_dob(value)
    elif key == "height":
        match = re.search(r"(\d{2,3}(?:\.\d+)?)\s*(?:cm)?", value, re.IGNORECASE)
        if match:
            height = float(match.group(1))
            if 100 <= height <= 250:
                return f"{height:g} CM"
        return value
    elif key == "contact":
        return extract_primary_indian_mobile(value)
    elif key == "district":
        return normalize_district(value)
    elif key == "marital_status":
        return normalize_marital_status(value)
    elif key == "education":
        return re.sub(r"\s*\.\s*", ".", value).upper()
    elif key in ["name", "father_name", "star", "caste", "religion"]:
        return value.title()
    return value


def extract_details(image: Image.Image) -> dict:
    reader = load_ocr()
    processed = preprocess_universal_image(image)
    results = reader.readtext(
        processed,
        detail=1,
        paragraph=False,
        decoder="greedy",
        batch_size=8,
        text_threshold=0.55,
        low_text=0.3,
    )
    lines = merge_ocr_lines(results)
    data = {key: "" for key in PATTERNS}

    def is_label(text: str) -> bool:
        return any(re.match(pattern, text, re.IGNORECASE) for pattern in PATTERNS.values())

    for i, line in enumerate(lines):
        line = line.strip()
        for key, pattern in PATTERNS.items():
            match = re.match(pattern, line, re.IGNORECASE)
            if not match:
                continue
            if data[key]:
                break
            value = line[match.end():].strip(" :;,/-*|.")
            if not value and i + 1 < len(lines):
                next_line = lines[i + 1].strip()
                if not is_label(next_line):
                    value = next_line
            if key == "contact" and i + 1 < len(lines) and not is_label(lines[i + 1]):
                value = f"{value} {lines[i + 1].strip()}"
            data[key] = clean_value(key, value)
            break

    full_text = " ".join(lines)
    full_lower = full_text.lower()

    if not data["contact"]:
        data["contact"] = extract_primary_indian_mobile(full_text)

    if not data["religion"]:
        for rel in ["christian", "hindu", "muslim"]:
            if re.search(rf"\b{rel}\b", full_lower):
                data["religion"] = rel.title()
                break
        if not data["religion"] and data["caste"]:
            data["religion"] = CASTE_TO_RELIGION.get(data["caste"].lower(), "")

    if not data["marital_status"]:
        if re.search(r"\bawaiting\s*divorce\b", full_lower):
            data["marital_status"] = "Awaiting Divorce"
        elif re.search(r"\b(?:second\s*marriage|2nd\s*marriage|remarriage)\b", full_lower):
            data["marital_status"] = "Second Marriage"
        elif re.search(r"\b(?:divorced|divorcee)\b", full_lower):
            data["marital_status"] = "Divorced"
        elif re.search(r"\b(?:widowed|widow|widower)\b", full_lower):
            data["marital_status"] = "Widowed"
        elif re.search(r"\bseparated\b", full_lower):
            data["marital_status"] = "Separated"
        elif re.search(r"\b(?:first\s*marriage|1st\s*marriage|never\s*married|unmarried)\b", full_lower):
            data["marital_status"] = "Never Married"

    return data


@lru_cache(maxsize=1)
def load_face_cascade():
    cascade_cls = getattr(cv2, "CascadeClassifier", None)
    cv2_data = getattr(cv2, "data", None)
    haarcascades = getattr(cv2_data, "haarcascades", None)
    if not cascade_cls or not haarcascades:
        return None
    cascade_path = os.path.join(haarcascades, "haarcascade_frontalface_default.xml")
    if not os.path.isfile(cascade_path):
        return None
    cascade = cascade_cls(cascade_path)
    return None if cascade.empty() else cascade


def detect_face_crop(bgr_img: np.ndarray):
    face_cascade = load_face_cascade()
    if face_cascade is None:
        return None
    try:
        gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
        faces = face_cascade.detectMultiScale(
            gray, scaleFactor=1.1, minNeighbors=5, minSize=(45, 45)
        )
    except Exception:
        return None
    if len(faces) == 0:
        return None

    x, y, w, h = max(faces, key=lambda rect: rect[2] * rect[3])
    img_h, img_w = bgr_img.shape[:2]

    pad_top = int(h * 0.45)
    pad_bottom = int(h * 0.55)
    pad_side = int(w * 0.45)

    x1 = max(0, x - pad_side)
    y1 = max(0, y - pad_top)
    x2 = min(img_w, x + w + pad_side)
    y2 = min(img_h, y + h + pad_bottom)
    return bgr_img[y1:y2, x1:x2]


def encode_profile_photo(image: Image.Image) -> str:
    pixels = np.asarray(image)
    width, height = image.size
    bgr_full = cv2.cvtColor(pixels, cv2.COLOR_RGB2BGR)

    photo = detect_face_crop(bgr_full)
    if photo is None:
        if is_whatsapp_vertical_card(image):
            photo = bgr_full[:max(1, int(height * 0.55)), :]
        else:
            photo = bgr_full[
                int(height * 0.30):max(1, int(height * 0.75)),
                :max(1, int(width * 0.32)),
            ]

    for max_edge in (1200, 960, 720, 480):
        scale = min(1.0, max_edge / max(photo.shape[:2]))
        candidate = photo
        if scale < 1.0:
            candidate = cv2.resize(
                photo,
                (max(1, int(photo.shape[1] * scale)), max(1, int(photo.shape[0] * scale))),
                interpolation=cv2.INTER_AREA,
            )

        for quality in range(85, 34, -10):
            encoded, buffer = cv2.imencode(".webp", candidate, [cv2.IMWRITE_WEBP_QUALITY, quality])
            if encoded and buffer.nbytes <= MAX_PHOTO_BYTES:
                return base64.b64encode(buffer.tobytes()).decode("ascii")

    raise ValueError("Unable to encode the cropped photo as WebP within 1 MB.")


def process_pil_image(source: Image.Image, filename: str) -> dict:
    if source.format and source.format not in {"JPEG", "PNG", "WEBP"}:
        raise ValueError("Unsupported format. Upload JPEG, PNG, or WEBP.")
    if source.width * source.height > MAX_IMAGE_PIXELS:
        raise ValueError("Image resolution exceeds 16 megapixels.")

    image = ImageOps.exif_transpose(source).convert("RGB")
    photo = encode_profile_photo(image)
    with ocr_lock:
        data = extract_details(image)

    return {
        "filename": filename,
        "status": "success",
        "data": data,
        "photo": {"mimeType": "image/webp", "base64": photo},
        "missingFields": [key for key, value in data.items() if not value],
    }


@app.get("/health")
def health():
    return jsonify(status="ok", modelLoaded=load_ocr.cache_info().currsize > 0)


@app.errorhandler(RequestEntityTooLarge)
def upload_too_large(_error):
    return jsonify(error="Maximum total upload size is 5 MB (up to 5 images, 1 MB each)."), 413


@app.errorhandler(BadRequest)
def invalid_request(_error):
    return jsonify(error="Invalid multipart upload."), 400


@app.post("/extract")
def extract_single():
    if request.mimetype != "multipart/form-data":
        return jsonify(error="Send a multipart/form-data request with an 'image' field."), 415

    images = request.files.getlist("image")
    if len(images) != 1 or not images[0].filename:
        return jsonify(error="Upload exactly one file in the 'image' field."), 400

    raw_bytes = images[0].read()
    if len(raw_bytes) > MAX_SINGLE_UPLOAD_BYTES:
        return jsonify(error="Maximum single image size is 1 MB."), 413

    try:
        with Image.open(io.BytesIO(raw_bytes)) as source:
            result = process_pil_image(source, images[0].filename)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except (OSError, SyntaxError):
        return jsonify(error="Invalid or unreadable image."), 400
    except Exception:
        app.logger.exception("Single profile extraction failed.")
        return jsonify(error="Unable to process the image."), 500

    return jsonify(
        data=result["data"],
        photo=result["photo"],
        missingFields=result["missingFields"],
    )


@app.post("/extract-bulk")
def extract_bulk():
    if request.mimetype != "multipart/form-data":
        return jsonify(error="Send a multipart/form-data request with 'images' field."), 415

    files = [f for f in (request.files.getlist("images") or request.files.getlist("image")) if f.filename]
    if not files:
        return jsonify(error="Select at least 1 image to upload."), 400

    if len(files) > MAX_BULK_FILES:
        return jsonify(error=f"You can upload a maximum of {MAX_BULK_FILES} images at a time."), 400

    results = []
    succeeded = 0

    for f in files:
        try:
            raw_bytes = f.read()
            if len(raw_bytes) > MAX_SINGLE_UPLOAD_BYTES:
                results.append({
                    "filename": f.filename,
                    "status": "error",
                    "error": "File exceeds 1 MB limit.",
                })
                continue

            with Image.open(io.BytesIO(raw_bytes)) as source:
                item = process_pil_image(source, f.filename)
                results.append(item)
                succeeded += 1
        except Exception as exc:
            results.append({
                "filename": f.filename,
                "status": "error",
                "error": str(exc),
            })

    return jsonify(
        total=len(results),
        succeeded=succeeded,
        failed=len(results) - succeeded,
        items=results,
    )


if __name__ == "__main__":
    app.run(
        host=os.environ.get("OCR_HOST", "127.0.0.1"),
        port=int(os.environ.get("OCR_PORT", "5001")),
    )
