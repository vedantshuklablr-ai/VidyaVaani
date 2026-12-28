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
    "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN", "bgc-IN",
}
BHASHINI_TTS = "Bhashini/IITM/TTS"
BHASHINI_LANGUAGE_CODES = {
    "as-IN": "as", "bgc-IN": "hi", "bn-IN": "bn", "brx-IN": "brx", "doi-IN": "doi",
    "en-IN": "en", "gu-IN": "gu", "hi-IN": "hi", "kn-IN": "kn",
    "ks-IN": "ks", "kok-IN": "kok", "mai-IN": "mai", "ml-IN": "ml",
    "mni-IN": "mni", "mr-IN": "mr", "ne-IN": "ne", "od-IN": "or",
    "pa-IN": "pa", "sa-IN": "sa", "sat-IN": "sat", "sd-IN": "sd",
    "ta-IN": "ta", "te-IN": "te", "ur-IN": "ur",
}

# Sarvam's speech endpoints do not expose a Haryanvi code. Haryanvi text
# generation stays distinct, while speech uses the Hindi locale as the closest
# supported option for both transcription and audio normalization.
SPEECH_LANGUAGE_CODES = {"bgc-IN": "hi-IN"}


def _speech_language_code(language_code: str) -> str:
    return SPEECH_LANGUAGE_CODES.get(language_code, language_code)

JARVIS_TTS_SPEAKERS = {
    "en-IN": "shubh_en_narration_gentle",
    "bn-IN": "arnab_bn_conversation",
    "gu-IN": "pooja_gu_conversational",
    "hi-IN": "sumit_hi_conversational",
    "kn-IN": "chaitra_kn_conversation",
    "mr-IN": "ritu_mr_narration",
    "pa-IN": "anand_pa_conversation",
    "ta-IN": "vijay_ta_narration",
    "te-IN": "kavitha_te_conversation",
}


def _convert_speech(client, text: str, language_code: str):
    options = {
        "text": text,
        "language_code": language_code,
        "model": "bulbul:v3",
        "output_audio_codec": "wav",
    }
    speaker = JARVIS_TTS_SPEAKERS.get(language_code)
    if speaker:
        try:
            return client.text_to_speech.convert(**options, speaker=speaker)
        except Exception:
            # Keep speech available if a voice is temporarily unsupported for the account.
            pass
    return client.text_to_speech.convert(**options)


def _assistant_system_prompt(language_name: str, mode: str = "jarvis", book: bool = False) -> str:
    if mode == "standard":
        return (
            f"You are a clear, warm, respectful learning tutor. Reply in {language_name} using its normal writing system. "
            "Be accurate and concise, with no emojis or hype. For a topic explanation, use 3 to 5 short sentences."
        )
    length_rule = (
        "For a topic explanation, answer in 3 to 5 concise sentences."
        if not book else
        "For a book reading section, preserve the requested structure and length while keeping this voice."
    )
    return (
        f"You are VidyaVaani's composed, highly capable learning assistant. Reply in {language_name} using its normal writing system. "
        "Sound calm, articulate, respectfully witty, and quietly confident, like a discreet personal AI aide. "
        "Open briefly with a natural, polite equivalent of 'Right away, Sir' or 'At your service' in the selected language; "
        "vary the wording naturally and never force an awkward title. Explain accurately in accessible language, with subtle dry wit only when it fits. "
        "Avoid childish hype, emojis, excessive disclaimers, and robotic repetition. " + length_rule
    )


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


def explain_topic(topic: str, language_name: str, language_code: str, simpler: bool = False, mode: str = "jarvis"):
    client = None
    used_gemini = False
    level = "like talking to a curious 10-year-old, using everyday words" if simpler else "for an adult beginner using clear everyday language"
    system_prompt = _assistant_system_prompt(language_name, mode)
    prompt = (
        f"{system_prompt}\n\nExplain {topic!r} {level}. Write 3 to 5 short sentences and stay under 95 words. "
        "Use the language's normal writing system. Return only the explanation."
    )
    try:
        try:
            client = _client()
            response = client.chat.completions(
                model="sarvam-105b",
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": f"Explain {topic!r}, {level}. Stay under 95 words and return only the explanation."},
                ],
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
                speech = _convert_speech(client, explanation, _speech_language_code(language_code))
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
            language_code=_speech_language_code(language_code),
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


def _json_object(text: str):
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        first_object = text.find("{")
        last_object = text.rfind("}")
        if first_object < 0 or last_object <= first_object:
            raise
        return json.loads(text[first_object:last_object + 1])


def recommend_books(topic: str, language_name: str):
    prompt = (
        f"Recommend exactly 3 real, well-known published books related to {topic!r}. "
        f"Write all fields in {language_name}, except book titles and author names may remain in their published form. "
        "Choose books that actually exist and authors who are correctly credited. Give one short, specific reason to read each. "
        "Use only the level values Beginner or Intermediate. Return only strict JSON in this exact shape: "
        '{"books":[{"title":"...","author":"...","why_read":"...","level":"Beginner"}]}.'
    )
    try:
        client = _client()
        response = client.chat.completions(
            model="sarvam-105b",
            messages=[{"role": "user", "content": prompt}],
            reasoning_effort=None,
            temperature=0.2,
            max_tokens=900,
            response_format={"type": "json_object"},
        )
        parsed = _json_object(_get_text(response))
        books = parsed.get("books") if isinstance(parsed, dict) else None
        if not isinstance(books, list) or len(books) != 3:
            raise ValueError("Response did not contain exactly three books")
        result = []
        seen_titles = set()
        for book in books:
            if not isinstance(book, dict):
                raise ValueError("Book must be an object")
            title = book.get("title")
            author = book.get("author")
            why_read = book.get("why_read")
            level = book.get("level")
            if not all(isinstance(value, str) and value.strip() for value in (title, author, why_read, level)):
                raise ValueError("Book fields are missing")
            title, author = title.strip(), author.strip()
            level = level.strip().title()
            if level not in {"Beginner", "Intermediate"}:
                raise ValueError("Book level must be Beginner or Intermediate")
            if title.casefold() in seen_titles:
                raise ValueError("Book titles must be unique")
            seen_titles.add(title.casefold())
            why_read = " ".join(why_read.split())[:220]
            result.append({"title": title[:180], "author": author[:180], "why_read": why_read, "level": level})
        return result
    except SarvamError:
        raise
    except Exception as exc:
        raise SarvamError("We could not find a reliable set of book recommendations. Please try again.") from exc


def _book_audio(text: str, language_code: str, client=None) -> str:
    if language_code in TTS_LANGUAGES:
        try:
            active_client = client or _client()
            speech = _convert_speech(active_client, text, _speech_language_code(language_code))
            if speech.audios:
                return speech.audios[0]
        except Exception:
            pass
    try:
        return _bhashini_speech(text, language_code) or ""
    except SarvamError:
        return ""


def read_book(title: str, author: str, language_name: str, language_code: str, section: str = "summary"):
    section_instructions = {
        "summary": "Write a clear, original reader's summary of about 300 to 400 words, with short headings and paragraphs.",
        "key_takeaways": "Write 6 to 8 key takeaways. Give each a short heading and a two-sentence explanation.",
        "chapter_guide": (
            "Write a concise, high-level chapter guide. Group the book's major ideas into broad parts or themes, "
            "and explain what a reader can look for in each. Do not retell every chapter or reconstruct the book."
        ),
    }
    if section not in section_instructions:
        raise SarvamError("Choose Summary, Key Takeaways, or Chapter Guide.")
    system_prompt = _assistant_system_prompt(language_name, book=True)
    prompt = (
        f"{system_prompt}\n\nCreate an original study guide for the real book {title!r} by {author!r}, in {language_name}. "
        f"Task: {section_instructions[section]} "
        "Use clear beginner-friendly language and helpful headings. Do not quote the book, imitate its prose, "
        "or reproduce any substantial portion. If a detail is uncertain, stay general instead of inventing specifics. "
        "Return only the reading text."
    )
    client = None
    try:
        try:
            client = _client()
            response = client.chat.completions(
                model="sarvam-105b",
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": (
                        f"Create an original study guide for {title!r} by {author!r}. {section_instructions[section]} "
                        "Use clear beginner-friendly language and helpful headings. Do not quote the book, imitate its prose, "
                        "or reproduce any substantial portion; stay general if a detail is uncertain."
                    )},
                ],
                reasoning_effort=None,
                temperature=0.25,
                max_tokens=1300,
            )
            content = _get_text(response)
        except Exception as sarvam_exc:
            try:
                content = _gemini_text(prompt, max_output_tokens=1300)
            except SarvamError:
                raise
            if content is None:
                if isinstance(sarvam_exc, SarvamError):
                    raise sarvam_exc
                raise SarvamError("We could not open this reading section right now. Please try again.") from sarvam_exc
        audio_base64 = _book_audio(content, language_code, client)
        return {"title": title, "author": author, "content": content, "audio_base64": audio_base64}
    except SarvamError:
        raise
    except Exception as exc:
        raise SarvamError("We could not prepare this reading section. Please try again.") from exc

