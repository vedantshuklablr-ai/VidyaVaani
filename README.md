# VidyaVaani

**Learn anything in your language.** VidyaVaani gives beginners short explanations, voice input, audio, and quizzes in English and 23 Indian languages, including Haryanvi. Learning history, bookmarks, and preferences save in the browser, so people can start right away without an account.

Live app: <https://vidyavaani-seven.vercel.app>

## Problem

New ideas can feel distant when they are introduced with technical words or in an unfamiliar language. VidyaVaani offers a clear first explanation in a language the learner chooses, with audio and a short quiz to help make the idea stick.

## Features

- Type or speak a question and get an explanation under 100 words.
- Choose English or one of 23 Indian languages, including Haryanvi, with native scripts shown in the language selectors.
- Ask for a simpler explanation, listen to available speech audio, and download the WAV file.
- Make a three-question multiple-choice quiz and see a score.
- Automatic browser-local learning history, searchable saved topics/bookmarks, and persistent language, theme, and reader text-size preferences.
- Accessible labels and keyboard focus, responsive layout, clear loading/error states, and bounded requests.

## Models and services

- Sarvam `sarvam-105b`: explanations and quiz questions.
- Gemini `gemini-4-carbon`: optional backend fallback for explanations and quizzes only when the Sarvam text call fails. Set `GEMINI_API_KEY` to enable it; Sarvam remains the primary provider.
- Sarvam `saaras:v4`: voice transcription for the supported Indian languages.
- Sarvam `bulbul:v3`: speech output for its supported languages.
- Haryanvi text uses the Haryanvi language prompt; voice input and speech output use Sarvam's Hindi locale because its speech APIs do not list a Haryanvi-specific code.
- BHASHINI `Bhashini/IITM/TTS`: configured as an optional TTS fallback for additional languages. Add a separate `BHASHINI_API_KEY` if available; without it, text explanations still work.

## Local setup

Requires Python 3.12 or newer.

```powershell
cd C:\path\to\VidyaVaani
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
notepad .env
```

Set `SARVAM_API_KEY` in `.env` (or `.env.local`, which overrides `.env` for local runs). For Gemini fallback, set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`; the default is `gemini-4-carbon`). For speech in additional languages, set `BHASHINI_API_KEY` too.

Start the app:

```powershell
uvicorn main:app --reload
```

Open <http://127.0.0.1:8000>. Backend health check: <http://127.0.0.1:8000/health>. `/config` reports whether optional Supabase variables exist; the frontend does not need or call it.

## Browser storage

The app saves up to 100 recent explanations, bookmarks, selected language, theme, assistant style, and book reader text size in the current browser's `localStorage`. These values stay on that device and browser profile; they do not sync across devices.

## Deploy to Vercel

1. Import the GitHub repository in Vercel. Keep the project root at the repository root; [`vercel.json`](vercel.json) routes requests to the FastAPI app and includes `static/`.
2. In **Project Settings → Environment Variables**, add `SARVAM_API_KEY`. Add `GEMINI_API_KEY` to enable the optional text fallback and `BHASHINI_API_KEY` for additional TTS coverage. Use Production, Preview, and Development as needed.
3. Redeploy after setting variables.

## Deploy to Render

This repository includes [`render.yaml`](render.yaml). Create a Render Blueprint from the repository, then add `SARVAM_API_KEY` in the service environment. Add `GEMINI_API_KEY` for the optional text fallback and `BHASHINI_API_KEY` for additional TTS coverage. Render installs `requirements.txt`, starts Uvicorn, and checks `/health`.

## Push to GitHub

```powershell
git status
git add .
git commit -m "Make VidyaVaani work without Supabase using localStorage"
git push
```

`.env`, `.env.local`, and local virtual environments are ignored. Check `git status` before pushing and keep all secret values out of commits and screenshots.
