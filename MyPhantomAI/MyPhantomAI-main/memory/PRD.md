# MyPhantomAI - Product Requirements

## Vision
A premium, mysterious, mobile-first AI assistant that is *self-learning* (multi-turn persistent context), capable of voice conversations with a deep human-like voice, file/image analysis, and creative writing (screenplays, stories). Owner & admin accounts bypass the paywall.

## Stack
- Frontend: React Native Expo (SDK 54), expo-router, expo-av (voice), expo-document-picker, expo-image-picker
- Backend: FastAPI, MongoDB (motor), JWT auth (bcrypt), emergentintegrations library
- AI Model: Claude Sonnet 4.5 (`claude-sonnet-4-5-20250929`) via EMERGENT_LLM_KEY
- Voice TTS: OpenAI tts-1-hd, voice "onyx" (deep) via EMERGENT_LLM_KEY
- Voice STT: OpenAI whisper-1 via EMERGENT_LLM_KEY
- Payments: Stripe (test key `sk_test_emergent`), $9.99 / 30 days one-time

## Roles
- **Owner** (`eric.uriel.hendrickson@gmail.com`) — auto-seeded, can manage admins, bypasses paywall
- **Admin** — added by owner, bypasses paywall
- **User** — free tier 10 msgs/day, must upgrade for voice/files/unlimited chat

## Features
### Chat (`/(tabs)/chat`)
- Multi-turn conversation with Claude Sonnet 4.5
- Voice input (press & hold mic → Whisper transcription)
- Voice output (tap volume icon on AI message → onyx voice playback)
- File attach (PDF, txt, md, json, csv, code → text extraction; png/jpg → image embed)
- Sessions drawer (list past conversations, switch, start new)
- Free quota counter

### Create (`/(tabs)/screenplay`)
- Screenplay mode (sluglines, action lines, character names CAPS)
- Story mode (long-form prose)
- Quick-start presets
- "Continue" button to extend the work

### Settings (`/(tabs)/settings`)
- Profile with role + Pro badges
- Subscription upgrade/extend
- **Admin Panel** (visible to owner/admins) — list admins; owner can add/remove
- About & sign out

### Paywall (`/paywall`)
- $9.99 / 30 days
- Stripe checkout flow (WebBrowser on mobile, location redirect on web)
- Auto-poll status → activate Pro on success
- Owner/admins see a "no payment needed" hint

## API Endpoints
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/admins`, `POST /api/admins`, `DELETE /api/admins/{email}`
- `POST /api/chat/send`, `GET /api/chat/sessions`, `GET /api/chat/sessions/{id}/messages`, `DELETE /api/chat/sessions/{id}`
- `POST /api/voice/tts`, `POST /api/voice/transcribe`
- `POST /api/files/extract`
- `POST /api/payments/checkout`, `GET /api/payments/status/{session_id}`

## Status
MVP complete: auth, chat (Claude 4.5), voice in/out (Whisper + onyx TTS), file embed, screenplay/story modes, Stripe paywall, owner/admin system.
