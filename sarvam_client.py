"""Sarvam SDK calls used by VidyaVaani."""

import base64
import json
import os
from io import BytesIO

from dotenv import load_dotenv
from sarvamai import SarvamAI

load_dotenv()


class SarvamError(Exception):
    """Safe error message suitable for the web UI."""


TTS_LANGUAGES = {
    "bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN",
    "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN",
}


def _client():
    api_key = os.getenv("SARVAM_API_KEY")
    if not api_key:
        raise SarvamError("The server is missing SARVAM_API_KEY. Add it to .env locally or your host environment settings.")
    try:
        return SarvamAI(api_subscription_key=api_key)
    except Exception as exc:
        raise SarvamError("The learning service could not be initialized. Check the server configuration.") from exc


def _get_text(response) -> str:
    try:
        text = response.choices[0].message.content
    except (AttributeError, IndexError, TypeError) as exc:
        raise SarvamError("The learning service returned an unexpected response. Please try again.") from exc
    if not text or not text.strip():
        raise SarvamError("The learning service returned an empty response. Please try again.")
    return text.strip()


def _under_100_words(text: str) -> str:
    return " ".join(text.strip().split()[:99])


def explain_topic(topic: str, language_name: str, language_code: str, simpler: bool = False):
    client = _client()
    level = "like talking to a curious 10-year-old, using everyday words" if simpler else "for an adult beginner using clear everyday language"
    prompt = (
        f"Explain {topic!r} in {language_name}, {level}. Write 3 or 4 short sentences and stay under 95 words. "
        "Use the language's normal writing system. Return only the explanation."
    )
    try:
        response = client.chat.completions(
            model="sarvam-105b",
            messages=[{"role": "user", "content": prompt}],
            reasoning_effort=None,
            temperature=0.35,
            max_tokens=320,
        )
        explanation = _under_100_words(_get_text(response))
        if language_code not in TTS_LANGUAGES:
            return explanation, None
        speech = client.text_to_speech.convert(
            text=explanation,
            language_code=language_code,
            model="bulbul:v3",
            output_audio_codec="wav",
        )
        if not speech.audios:
            raise SarvamError("Your explanation is ready, but audio could not be created. Please try again.")
        return explanation, speech.audios[0]
    except SarvamError:
        raise
    except Exception as exc:
        raise SarvamError("We could not create the explanation and audio right now. Please try again.") from exc


def transcribe_audio(data: bytes, filename: str, content_type: str, language_code: str) -> str:
    client = _client()
    audio_file = BytesIO(data)
    audio_file.name = filename
    codec = {
        "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "x-wav",
        "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "mp4", "audio/aac": "aac",
        "audio/flac": "flac", "application/octet-stream": "webm",
    }.get(content_type, "webm")
    try:
        response = client.speech_to_text.transcribe(
            file=(filename, audio_file, content_type),
            model="saaras:v4",
            mode="transcribe",
            language_code=language_code,
            input_audio_codec=codec,
        )
        transcript = response.transcript or ""
        if not transcript.strip():
            raise SarvamError("We could not hear a question in that recording. Please try again.")
        return transcript.strip()
    except SarvamError:
        raise
    except Exception as exc:
        raise SarvamError("We could not understand that recording. Please try again.") from exc


def generate_quiz(topic: str, explanation: str, language_name: str):
    client = _client()
    prompt = (
        f"Create exactly 3 beginner multiple-choice questions in {language_name} based only on this explanation.\n"
        f"Topic: {topic}\nExplanation: {explanation}\n"
        "Return a strict JSON object with exactly this shape and no surrounding prose: "
        '{"questions":[{"question":"...","options":["...","...","...","..."],"answer_index":0}]}. '
        "Each question must have exactly 4 distinct options. answer_index is an integer from 0 to 3."
    )
    try:
        response = client.chat.completions(
            model="sarvam-105b",
            messages=[{"role": "user", "content": prompt}],
            reasoning_effort=None,
            temperature=0.25,
            max_tokens=900,
            response_format={"type": "json_object"},
        )
        parsed = json.loads(_get_text(response))
        questions = parsed.get("questions") if isinstance(parsed, dict) else None
        if not isinstance(questions, list) or len(questions) != 3:
            raise ValueError("Response did not contain exactly three questions")
        result = []
        for question in questions:
            if not isinstance(question, dict):
                raise ValueError("Question must be an object")
            options = question.get("options")
            answer_index = question.get("answer_index")
            prompt_text = question.get("question")
            if (not isinstance(prompt_text, str) or not prompt_text.strip()
                    or not isinstance(options, list) or len(options) != 4
                    or not all(isinstance(option, str) and option.strip() for option in options)
                    or type(answer_index) is not int or answer_index not in range(4)):
                raise ValueError("Question has invalid fields")
            result.append({"question": prompt_text.strip(), "options": [option.strip() for option in options], "answer_index": answer_index})
        return result
    except SarvamError:
        raise
    except Exception as exc:
        raise SarvamError("We could not prepare a valid three-question quiz. Please try again.") from exc

