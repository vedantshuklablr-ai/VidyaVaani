"""Sarvam SDK calls used by VidyaVaani."""

import base64
import httpx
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
BHASHINI_TTS = "Bhashini/IITM/TTS"
BHASHINI_LANGUAGE_CODES = {
    "as-IN": "as", "bn-IN": "bn", "brx-IN": "brx", "doi-IN": "doi",
    "en-IN": "en", "gu-IN": "gu", "hi-IN": "hi", "kn-IN": "kn",
    "ks-IN": "ks", "kok-IN": "kok", "mai-IN": "mai", "ml-IN": "ml",
    "mni-IN": "mni", "mr-IN": "mr", "ne-IN": "ne", "od-IN": "or",
    "pa-IN": "pa", "sa-IN": "sa", "sat-IN": "sat", "sd-IN": "sd",
    "ta-IN": "ta", "te-IN": "te", "ur-IN": "ur",
}


def _bhashini_speech(text: str, language_code: str):
    api_key = os.getenv("BHASHINI_API_KEY")
    if not api_key:
        return None
    payload = {
        "pipelineTasks": [{
            "taskType": "tts",
            "config": {
                "language": {"sourceLanguage": BHASHINI_LANGUAGE_CODES[language_code]},
                "serviceId": BHASHINI_TTS,
                "gender": "female",
                "speed": 1.0,
            },
        }],
        "inputData": {"input": [{"source": text}]},
    }
    try:
        response = httpx.post(
            "https://dhruva-api.bhashini.gov.in/services/inference/pipeline",
            headers={"Authorization": api_key, "Content-Type": "application/json", "Accept": "*/*"},
            json=payload,
            timeout=45.0,
        )
        response.raise_for_status()
        audio = response.json()["pipelineResponse"][0]["audio"][0]["audioContent"]
        if not isinstance(audio, str) or not audio:
            raise ValueError("Missing audio content")
        base64.b64decode(audio, validate=True)
        return audio
    except Exception as exc:
        raise SarvamError("Your explanation is ready, but speech audio could not be created for this language. Please try again.") from exc


def _client():
    api_key = os.getenv("SARVAM_API_KEY")
    if not api_key:
        raise SarvamError("The server is missing SARVAM_API_KEY. Add it to .env locally or your host environment settings.")
    try:
        return SarvamAI(api_subscription_key=api_key)
    except Exception as exc:
        raise SarvamError("The learning service could not be initialized. Check the server configuration.") from exc


def _gemini_text(prompt: str, max_output_tokens: int = 700):
    """Use Gemini only as a backend fallback when the Sarvam text call fails."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip().strip("\"'").strip()
    if not api_key:
        return None
    try:
        from google import genai

        client = genai.Client(api_key=api_key)
        response = client.interactions.create(
            model=os.getenv("GEMINI_MODEL", "gemini-4-carbon").strip() or "gemini-4-carbon",
            input=prompt,
            generation_config={"max_output_tokens": max_output_tokens},
        )
        text = response.output_text
        if not text or not text.strip():
            raise ValueError("Gemini returned empty text")
        return text.strip()
    except Exception as exc:
        raise SarvamError("The backup learning model is unavailable right now. Please try again.") from exc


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
    client = None
    used_gemini = False
    level = "like talking to a curious 10-year-old, using everyday words" if simpler else "for an adult beginner using clear everyday language"
    prompt = (
        f"Explain {topic!r} in {language_name}, {level}. Write 3 or 4 short sentences and stay under 95 words. "
        "Use the language's normal writing system. Return only the explanation."
    )
    try:
        try:
            client = _client()
            response = client.chat.completions(
                model="sarvam-105b",
                messages=[{"role": "user", "content": prompt}],
                reasoning_effort=None,
                temperature=0.35,
                max_tokens=320,
            )
            explanation = _under_100_words(_get_text(response))
        except Exception as sarvam_exc:
            try:
                fallback = _gemini_text(prompt, max_output_tokens=320)
            except SarvamError:
                raise
            if fallback is None:
                if isinstance(sarvam_exc, SarvamError):
                    raise sarvam_exc
                raise SarvamError("We could not create your explanation right now. Please try again.") from sarvam_exc
            explanation = _under_100_words(fallback)
            used_gemini = True

        if language_code in TTS_LANGUAGES:
            try:
                if client is None:
                    client = _client()
                speech = client.text_to_speech.convert(
                    text=explanation,
                    language_code=language_code,
                    model="bulbul:v3",
                    output_audio_codec="wav",
                )
                if not speech.audios:
                    raise ValueError("No audio returned")
                return explanation, speech.audios[0]
            except Exception as speech_exc:
                if os.getenv("BHASHINI_API_KEY"):
                    return explanation, _bhashini_speech(explanation, language_code)
                if used_gemini:
                    return explanation, None
                raise SarvamError("Your explanation is ready, but audio could not be created. Please try again.") from speech_exc
        return explanation, _bhashini_speech(explanation, language_code)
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
    prompt = (
        f"Create exactly 3 beginner multiple-choice questions in {language_name} based only on this explanation.\n"
        f"Topic: {topic}\nExplanation: {explanation}\n"
        "Return a strict JSON object with exactly this shape and no surrounding prose: "
        '{"questions":[{"question":"...","options":["...","...","...","..."],"answer_index":0}]}. '
        "Each question must have exactly 4 distinct options. answer_index is an integer from 0 to 3."
    )
    try:
        try:
            client = _client()
            response = client.chat.completions(
                model="sarvam-105b",
                messages=[{"role": "user", "content": prompt}],
                reasoning_effort=None,
                temperature=0.25,
                max_tokens=900,
                response_format={"type": "json_object"},
            )
            raw = _get_text(response)
        except Exception as sarvam_exc:
            try:
                raw = _gemini_text(prompt, max_output_tokens=900)
            except SarvamError:
                raise
            if raw is None:
                if isinstance(sarvam_exc, SarvamError):
                    raise sarvam_exc
                raise SarvamError("We could not prepare your quiz right now. Please try again.") from sarvam_exc
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            first_object = raw.find("{")
            last_object = raw.rfind("}")
            if first_object < 0 or last_object <= first_object:
                raise
            parsed = json.loads(raw[first_object:last_object + 1])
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

