"""VidyaVaani FastAPI application."""

from collections import defaultdict, deque
import os
from pathlib import Path
import time
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR / ".env.local", override=True)

from sarvam_client import SarvamError, explain_topic, generate_quiz, read_book, recommend_books, transcribe_audio

STATIC_DIR = BASE_DIR / "static"
LANGUAGE_NAMES = {
    "as-IN": "Assamese",
    "bgc-IN": "Haryanvi",
    "bn-IN": "Bengali",
    "brx-IN": "Bodo",
    "doi-IN": "Dogri",
    "en-IN": "English",
    "gu-IN": "Gujarati",
    "hi-IN": "Hindi",
    "kn-IN": "Kannada",
    "ks-IN": "Kashmiri",
    "kok-IN": "Konkani",
    "mai-IN": "Maithili",
    "ml-IN": "Malayalam",
    "mni-IN": "Manipuri",
    "mr-IN": "Marathi",
    "ne-IN": "Nepali",
    "od-IN": "Odia",
    "pa-IN": "Punjabi",
    "sa-IN": "Sanskrit",
    "sat-IN": "Santali",
    "sd-IN": "Sindhi",
    "ta-IN": "Tamil",
    "te-IN": "Telugu",
    "ur-IN": "Urdu",
}
app = FastAPI(title="VidyaVaani", description="Learn anything in your language")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# Lightweight repeat-request limit. Shared storage such as Redis is recommended at scale.
_request_times = defaultdict(deque)
_rate_limit = 12
_rate_window = 60


class ExplainRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=300)
    language: str
    simpler: bool = False
    mode: Literal["jarvis", "standard"] = "jarvis"


class QuizRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=300)
    explanation: str = Field(min_length=1, max_length=2000)
    language: str


class BookRecommendRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=300)
    language: str


class BookReadRequest(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    author: str = Field(min_length=1, max_length=180)
    language: str
    section: Literal["summary", "key_takeaways", "chapter_guide"] = "summary"


def _rate_limit_request(request: Request):
    now = time.monotonic()
    address = request.client.host if request.client else "unknown"
    history = _request_times[address]
    while history and now - history[0] > _rate_window:
        history.popleft()
    if len(history) >= _rate_limit:
        raise HTTPException(status_code=429, detail="Too many requests. Please wait a moment and try again.")
    history.append(now)


def _language(language: str) -> str:
    if language not in LANGUAGE_NAMES:
        raise HTTPException(status_code=400, detail="Choose one of the listed supported languages.")
    return language


def _raise_service_error(exc: Exception):
    message = str(exc) if isinstance(exc, SarvamError) else "The learning service is unavailable. Please try again."
    raise HTTPException(status_code=502, detail=message) from exc


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/config")
def public_config():
    """Report whether optional Supabase settings are present without exposing keys."""
    project_url = os.getenv("SUPABASE_URL", "").strip().strip("\"'").strip()
    public_key = os.getenv("SUPABASE_ANON_KEY", "").strip().strip("\"'").strip()
    return {"supabase_enabled": bool(project_url and public_key)}


@app.post("/transcribe")
async def transcribe(request: Request, audio: UploadFile = File(...), language: str = Form("en-IN")):
    _rate_limit_request(request)
    language_code = _language(language)
    accepted_types = {
        "audio/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/mpeg",
        "audio/mp3", "audio/mp4", "audio/aac", "audio/flac", "application/octet-stream",
    }
    media_type = (audio.content_type or "").split(";")[0].lower()
    if media_type and media_type not in accepted_types:
        raise HTTPException(status_code=415, detail="Use a WebM, OGG, WAV, MP3, AAC, or MP4 recording.")
    data = await audio.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="That recording is too large. Please record a shorter question.")
    if not data:
        raise HTTPException(status_code=400, detail="No audio was received. Please record your question again.")
    try:
        transcript = transcribe_audio(data, audio.filename or "question.webm", media_type or "audio/webm", language_code)
        return {"transcript": transcript}
    except Exception as exc:
        _raise_service_error(exc)


@app.post("/explain")
def explain(payload: ExplainRequest, request: Request):
    _rate_limit_request(request)
    code = _language(payload.language)
    if not payload.topic.strip():
        raise HTTPException(status_code=400, detail="Enter a topic to get started.")
    try:
        text, audio = explain_topic(payload.topic.strip(), LANGUAGE_NAMES[code], code, payload.simpler, payload.mode)
        return {"explanation": text, "audio_base64": audio}
    except Exception as exc:
        _raise_service_error(exc)


@app.post("/quiz")
def quiz(payload: QuizRequest, request: Request):
    _rate_limit_request(request)
    code = _language(payload.language)
    try:
        return {"questions": generate_quiz(payload.topic.strip(), payload.explanation.strip(), LANGUAGE_NAMES[code])}
    except Exception as exc:
        _raise_service_error(exc)


@app.post("/books/recommend")
def books_recommend(payload: BookRecommendRequest, request: Request):
    _rate_limit_request(request)
    code = _language(payload.language)
    if not payload.topic.strip():
        raise HTTPException(status_code=400, detail="Enter a topic to find books.")
    try:
        return {"books": recommend_books(payload.topic.strip(), LANGUAGE_NAMES[code])}
    except Exception as exc:
        _raise_service_error(exc)


@app.post("/books/read")
def books_read(payload: BookReadRequest, request: Request):
    _rate_limit_request(request)
    code = _language(payload.language)
    if not payload.title.strip() or not payload.author.strip():
        raise HTTPException(status_code=400, detail="Choose a book with a title and author.")
    try:
        return read_book(payload.title.strip(), payload.author.strip(), LANGUAGE_NAMES[code], code, payload.section)
    except Exception as exc:
        _raise_service_error(exc)

