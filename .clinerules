# PHOTON — "Your Personal AI Photographer"

Monorepo for the **PHOTON** AI photography application, organized into two top-level directories:
- `backend/` — Python FastAPI service
- `mobile/` — Expo TypeScript mobile app

## Locked Stack Rules

### Mobile (`mobile/`)
- **Framework**: Expo SDK 58 with TypeScript
- **Navigation**: Expo Router with 5 tabs (`index`, `live`, `recreate`, `explore`, `collection`) plus dynamic routes `card/[id]` and `chat/[sessionId]`
- **Core Expo Packages**: `expo-camera`, `expo-image-picker`, `expo-speech`, `expo-file-system`
- **API Configuration**: Configured via `mobile/.env.local` (`EXPO_PUBLIC_API_URL`)

### Backend (`backend/`)
- **Runtime**: Python 3.11+
- **Web Framework**: FastAPI served with Uvicorn (`--host 0.0.0.0 --port 8000`)
- **AI SDK & Model**: `google-genai` SDK using `gemini-4-hydrogen`
- **Validation**: Pydantic v2
- **Image Processing**: Pillow
- **Database / Storage**: `supabase` Python client

## Security & Data Persistence Rules
- **Secrets**: All secrets (e.g., `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`) stay strictly in `backend/.env`. Never expose secrets in `mobile/` or client-side code.
- **Picture Cards Persistence**: Never auto-save analyses as Picture Cards—only persist on explicit Save or Publish.
