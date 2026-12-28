# VidyaVaani

**Learn anything in your language.** VidyaVaani gives beginners short explanations, voice input, audio, and quizzes in English and 22 Indian languages. It also supports optional Supabase accounts for private learning history, bookmarks, and preferences.

Live app: <https://vidyavaani-seven.vercel.app>

## Problem

New ideas can feel distant when they are introduced with technical words or in an unfamiliar language. VidyaVaani offers a clear first explanation in a language the learner chooses, with audio and a short quiz to help make the idea stick.

## Features

- Type or speak a question and get an explanation under 100 words.
- Choose English or one of 22 Indian languages, with native scripts shown in the language selectors.
- Ask for a simpler explanation, listen to available speech audio, and download the WAV file.
- Make a three-question multiple-choice quiz and see a score.
- Optional Supabase email/password authentication, profile preferences, history search, bookmarks, and light/dark theme sync.
- Guests can use the learning features without signing in. Supabase credentials and the SQL schema are needed for account sync.
- Accessible labels and keyboard focus, responsive layout, clear loading/error states, and bounded requests.

## Models and services

- Sarvam `sarvam-105b`: explanations and quiz questions.
- Gemini `gemini-4-carbon`: optional backend fallback for explanations and quizzes only when the Sarvam text call fails. Set `GEMINI_API_KEY` to enable it; Sarvam remains the primary provider.
- Sarvam `saaras:v4`: voice transcription for the supported Indian languages.
- Sarvam `bulbul:v3`: speech output for its supported languages.
- BHASHINI `Bhashini/IITM/TTS`: configured as an optional TTS fallback for additional languages. Add a separate `BHASHINI_API_KEY` if available; without it, text explanations still work.
- Supabase Auth and Postgres: optional identity and per-user data protected by Row Level Security (RLS). The browser uses only the public anon key; there is no service-role key in this app.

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

Set `SARVAM_API_KEY` in `.env`. For Gemini fallback, set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`; the default is `gemini-4-carbon`). For speech in additional languages, set `BHASHINI_API_KEY` too. To enable sign-in and synced user data, create a Supabase project and set `SUPABASE_URL` and `SUPABASE_ANON_KEY` as described below. Never put a service-role key in `.env.example`, frontend code, or browser storage.

Run the Supabase SQL in the next section, then start the app:

```powershell
uvicorn main:app --reload
```

Open <http://127.0.0.1:8000>. Backend health check: <http://127.0.0.1:8000/health>. The public browser configuration endpoint is <http://127.0.0.1:8000/config>; it returns only the Supabase project URL and anon key.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run the contents of [`supabase_schema.sql`](supabase_schema.sql). It creates `profiles` and `learning_history`, enables RLS, and adds per-user read, insert, update, and delete policies.
3. Copy the project URL and **anon/public** key from **Project Settings → API**. Add them to `.env` as `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
4. In **Authentication → URL Configuration**, add your local app URL (`http://127.0.0.1:8000`) and deployed Vercel URL to the allowed redirect URLs if email confirmation is enabled.
5. Refresh the app and create an account. Each user's profile and learning rows are scoped by `auth.uid()` in RLS.

The SQL file can be run again safely: table/index creation is idempotent and the named policies are replaced. Sign-in and database sync stay unavailable until the Supabase URL, anon key, and schema are configured. Guest explanations remain available.

## Deploy to Vercel

1. Import the GitHub repository in Vercel. Keep the project root at the repository root; [`vercel.json`](vercel.json) routes requests to the FastAPI app and includes `static/`.
2. In **Project Settings → Environment Variables**, add `SARVAM_API_KEY`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY`. Add a rotated `GEMINI_API_KEY` to enable the Gemini text fallback and `BHASHINI_API_KEY` for additional TTS coverage. Use Production, Preview, and Development as needed.
3. Redeploy after setting variables. Add the production URL to Supabase's allowed redirect URLs.

`/config` intentionally exposes only the Supabase URL and anon/public key needed by the browser SDK. It never returns the Sarvam key or any service-role key. RLS is what protects each user's data; the anon key is designed to be public.

## Deploy to Render

This repository includes [`render.yaml`](render.yaml). Create a Render Blueprint from the repository, then add `SARVAM_API_KEY`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY` in the service environment. Add `GEMINI_API_KEY` for the optional text fallback and `BHASHINI_API_KEY` for additional TTS coverage. Render installs `requirements.txt`, starts Uvicorn, and checks `/health`.

## Push to GitHub

```powershell
git status
git add .
git commit -m "Add Supabase auth, history, all Indian languages, and UI upgrade"
git push
```

`.env`, `.env.local`, and local virtual environments are ignored. Check `git status` before pushing and keep all secret values out of commits and screenshots.
