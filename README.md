# VidyaVaani

**Learn anything in your language.** VidyaVaani is a small, welcoming learning app for people who want a clear introduction to a topic in English or an Indian language.

**Live app:** <https://vidyavaani-seven.vercel.app>

## The problem

People often meet unfamiliar ideas in language that feels too technical or distant. VidyaVaani gives beginners a short explanation in a familiar language, lets them listen, and offers a quick way to check what they understood.

## Features

- Ask about a topic by typing or recording a spoken question.
- Choose English or any of 22 Indian languages: Assamese, Bengali, Bodo, Dogri, Gujarati, Hindi, Kannada, Kashmiri, Konkani, Maithili, Malayalam, Manipuri, Marathi, Nepali, Odia, Punjabi, Sanskrit, Santali, Sindhi, Tamil, Telugu, or Urdu.
- Read an explanation limited to 99 words and listen to its audio version in all 22 listed Indian languages and English. Sarvam `bulbul:v3` supplies audio in 10 Indian languages and English; BHASHINI `Bhashini/IITM/TTS` supplies the other languages.
- Ask for a simpler explanation.
- Generate a three-question multiple-choice quiz and see a score with feedback.
- Record voice questions for up to 25 seconds. The browser records WebM or OGG where supported; the Sarvam speech endpoint also accepts WAV, MP3, AAC, and MP4. Uploads are limited to 8 MB.
- Responsive layout, keyboard focus states, labels, and live status messages.
- Request validation, a per-process limit of 12 requests per minute per client, and friendly errors.

## Models and stack

- `sarvam-105b` creates explanations, simpler explanations, and quiz questions.
- `bulbul:v3` creates speech audio.
- BHASHINI `Bhashini/IITM/TTS` supplies speech audio in the remaining supported languages. It requires a separate BHASHINI inference API key.
- `saaras:v4` transcribes voice questions in 22 Indian languages and English.
- FastAPI, plain HTML/CSS/JavaScript, and the official `sarvamai` Python SDK.

## Run locally

Requires Python 3.12 and a Sarvam API key.

### PowerShell

```powershell
cd C:\path\to\VidyaVaani
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
notepad .env
```

Set `SARVAM_API_KEY` in `.env` to the key from your Sarvam account and `BHASHINI_API_KEY` to your inference key from the BHASHINI developer portal. The Sarvam key is needed for explanations, quizzes, voice input, and Sarvam audio. BHASHINI audio fills the TTS language gaps. Both keys are loaded by the backend and never sent to the browser. Do not commit `.env`.

```powershell
uvicorn main:app --reload
```

Visit <http://127.0.0.1:8000>. Check the backend with <http://127.0.0.1:8000/health>.

## Deploy on Render

1. Push this project to a GitHub repository (steps below).
2. In Render, choose **New → Blueprint** and select the repository. Render reads `render.yaml`. You can also create a **Web Service** manually with build command `pip install -r requirements.txt`, start command `uvicorn main:app --host 0.0.0.0 --port $PORT`, and health check path `/health`.
3. In the service's **Environment** settings, add `SARVAM_API_KEY` with your Sarvam key. Keep it there rather than in the repository.
4. Deploy and open the `onrender.com` URL.

## Deploy on Vercel

1. Import the GitHub repository as a new Vercel project. Keep the project root set to this repository's root; Vercel detects the FastAPI `app` in `main.py` and installs from `requirements.txt`.
2. In **Project Settings → Environment Variables**, add `SARVAM_API_KEY` and `BHASHINI_API_KEY` for the Production, Preview, and/or Development environments you plan to use. Save and redeploy after adding them. Without the BHASHINI key, explanations still work for every language, but audio for languages outside Sarvam's TTS coverage is unavailable.
3. Open the deployment URL. The app serves the HTML interface and API from the same FastAPI app. The Vercel configuration routes requests to the `main.py` Python function and includes the `static/` assets.

## Push to a public GitHub repository

Create an empty public repository on GitHub, then from this project folder:

```powershell
git init
git add .
git status
git commit -m "Build VidyaVaani learning app"
git branch -M main
git remote add origin https://github.com/vedantshuklablr-ai/VidyaVaani.git
git push -u origin main
```

Before committing, confirm `.env` does not appear in `git status`. `.gitignore` excludes it. If Git prompts for authentication, use GitHub's browser sign-in or a configured credential manager.

## Notes

The in-memory rate limit is a lightweight guard for a hackathon app. On serverless deployments, limits are per running instance rather than shared across every instance. For a public production service, use a shared rate limiter such as Redis. Voice recording requires microphone permission and a secure browser context; `localhost` is treated as secure for local development.
