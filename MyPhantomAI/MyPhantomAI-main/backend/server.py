"""MyPhantomAI - FastAPI backend
Smart self-learning AI with voice chat, file embed, screenplays, paywall, owner/admin system.
"""
import os
import io
import uuid
import base64
import logging
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional, Literal

import jwt
import bcrypt
from fastapi import FastAPI, APIRouter, HTTPException, Depends, UploadFile, File, Form, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr
from dotenv import load_dotenv

from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
from emergentintegrations.llm.openai.text_to_speech import OpenAITextToSpeech
from emergentintegrations.llm.openai.speech_to_text import OpenAISpeechToText
from emergentintegrations.payments.stripe.checkout import (
    StripeCheckout, CheckoutSessionRequest
)

import PyPDF2

# ---------- Config ----------
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
EMERGENT_LLM_KEY = os.environ["EMERGENT_LLM_KEY"]
STRIPE_API_KEY = os.environ["STRIPE_API_KEY"]
JWT_SECRET = os.environ["JWT_SECRET"]
OWNER_EMAIL = os.environ["OWNER_EMAIL"].lower().strip()
OWNER_DEFAULT_PASSWORD = os.environ["OWNER_DEFAULT_PASSWORD"]

JWT_ALG = "HS256"
JWT_EXP_DAYS = 30
FREE_DAILY_MSG_LIMIT = 10
PRO_PRICE_USD = 9.99
PRO_DAYS = 30
AI_MODEL = "claude-sonnet-4-5-20250929"
AI_PROVIDER = "anthropic"

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("phantom")

# ---------- DB ----------
client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

# ---------- App ----------
app = FastAPI(title="MyPhantomAI")
api = APIRouter(prefix="/api")
bearer = HTTPBearer(auto_error=False)

# ---------- Models ----------
class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: Optional[str] = None

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class UserOut(BaseModel):
    id: str
    email: str
    name: Optional[str] = None
    role: Literal["owner", "admin", "user"]
    has_pro: bool
    pro_expires_at: Optional[str] = None
    daily_messages_used: int = 0

class TokenOut(BaseModel):
    access_token: str
    user: UserOut

class ChatSendIn(BaseModel):
    session_id: Optional[str] = None
    text: str
    mode: Literal["chat", "screenplay", "story"] = "chat"
    image_base64: Optional[str] = None  # for image attachments
    file_text: Optional[str] = None     # for PDF/text extracted content (sent as context)
    file_name: Optional[str] = None

class ChatMessageOut(BaseModel):
    id: str
    session_id: str
    role: str
    text: str
    created_at: str

class ChatSendOut(BaseModel):
    session_id: str
    reply: str
    user_message: ChatMessageOut
    assistant_message: ChatMessageOut

class SessionOut(BaseModel):
    id: str
    title: str
    mode: str
    created_at: str
    updated_at: str

class TTSIn(BaseModel):
    text: str
    voice: Literal["onyx", "echo", "fable", "alloy", "ash", "coral", "nova", "sage", "shimmer"] = "onyx"

class TTSOut(BaseModel):
    audio_base64: str
    mime_type: str = "audio/mpeg"

class TranscribeOut(BaseModel):
    text: str

class AdminAddIn(BaseModel):
    email: EmailStr

class CheckoutOut(BaseModel):
    url: str
    session_id: str

class CheckoutStatusOut(BaseModel):
    payment_status: str
    status: str
    pro_activated: bool

# ---------- Helpers ----------
def now_utc():
    return datetime.now(timezone.utc)

def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False

def make_token(user_id: str) -> str:
    payload = {"sub": user_id, "exp": now_utc() + timedelta(days=JWT_EXP_DAYS)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)

def decode_token(token: str) -> str:
    try:
        data = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
        return data["sub"]
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

def serialize_user(u: dict) -> UserOut:
    pro_expires = u.get("pro_expires_at")
    has_pro = bool(pro_expires and pro_expires > now_utc())
    if u.get("role") in ("owner", "admin"):
        has_pro = True
    today_key = now_utc().strftime("%Y-%m-%d")
    daily_used = u.get("daily_messages", {}).get(today_key, 0)
    return UserOut(
        id=u["id"],
        email=u["email"],
        name=u.get("name"),
        role=u["role"],
        has_pro=has_pro,
        pro_expires_at=pro_expires.isoformat() if pro_expires else None,
        daily_messages_used=daily_used,
    )

async def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    if not creds or not creds.credentials:
        raise HTTPException(status_code=401, detail="Missing token")
    user_id = decode_token(creds.credentials)
    user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user

def user_has_full_access(user: dict) -> bool:
    if user.get("role") in ("owner", "admin"):
        return True
    pro = user.get("pro_expires_at")
    return bool(pro and pro > now_utc())

async def increment_daily_usage(user: dict):
    today = now_utc().strftime("%Y-%m-%d")
    await db.users.update_one(
        {"id": user["id"]},
        {"$inc": {f"daily_messages.{today}": 1}}
    )

# ---------- Owner seed ----------
@app.on_event("startup")
async def on_startup():
    await db.users.create_index("email", unique=True)
    await db.users.create_index("id", unique=True)
    await db.sessions.create_index("user_id")
    await db.messages.create_index("session_id")
    existing = await db.users.find_one({"email": OWNER_EMAIL})
    if not existing:
        owner = {
            "id": str(uuid.uuid4()),
            "email": OWNER_EMAIL,
            "name": "Owner",
            "password_hash": hash_password(OWNER_DEFAULT_PASSWORD),
            "role": "owner",
            "pro_expires_at": None,
            "daily_messages": {},
            "created_at": now_utc(),
        }
        await db.users.insert_one(owner)
        logger.info(f"Seeded owner account: {OWNER_EMAIL}")
    else:
        # Ensure owner role is preserved
        if existing.get("role") != "owner":
            await db.users.update_one({"email": OWNER_EMAIL}, {"$set": {"role": "owner"}})

# ---------- Auth ----------
@api.post("/auth/signup", response_model=TokenOut)
async def signup(body: SignupIn):
    email = body.email.lower().strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    role = "owner" if email == OWNER_EMAIL else "user"
    user = {
        "id": str(uuid.uuid4()),
        "email": email,
        "name": body.name or email.split("@")[0],
        "password_hash": hash_password(body.password),
        "role": role,
        "pro_expires_at": None,
        "daily_messages": {},
        "created_at": now_utc(),
    }
    await db.users.insert_one(user)
    token = make_token(user["id"])
    return TokenOut(access_token=token, user=serialize_user(user))

@api.post("/auth/login", response_model=TokenOut)
async def login(body: LoginIn):
    email = body.email.lower().strip()
    user = await db.users.find_one({"email": email}, {"_id": 0})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = make_token(user["id"])
    return TokenOut(access_token=token, user=serialize_user(user))

@api.get("/auth/me", response_model=UserOut)
async def me(user: dict = Depends(get_current_user)):
    return serialize_user(user)

# ---------- Admin management ----------
@api.get("/admins")
async def list_admins(user: dict = Depends(get_current_user)):
    if user["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Forbidden")
    admins = await db.users.find(
        {"role": {"$in": ["owner", "admin"]}}, {"_id": 0, "id": 1, "email": 1, "name": 1, "role": 1}
    ).to_list(200)
    return {"admins": admins}

@api.post("/admins")
async def add_admin(body: AdminAddIn, user: dict = Depends(get_current_user)):
    if user["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can add admins")
    email = body.email.lower().strip()
    target = await db.users.find_one({"email": email})
    if not target:
        # create a placeholder admin account with random password they can later reset
        placeholder_pw = str(uuid.uuid4())
        new_admin = {
            "id": str(uuid.uuid4()),
            "email": email,
            "name": email.split("@")[0],
            "password_hash": hash_password(placeholder_pw),
            "role": "admin",
            "pro_expires_at": None,
            "daily_messages": {},
            "created_at": now_utc(),
            "pending_signup": True,
        }
        await db.users.insert_one(new_admin)
        return {"ok": True, "created": True, "email": email,
                "note": "Admin pre-created. They must sign up to set their password (we'll match them by email)."}
    if target["role"] == "owner":
        raise HTTPException(status_code=400, detail="Cannot modify owner role")
    await db.users.update_one({"email": email}, {"$set": {"role": "admin"}})
    return {"ok": True, "created": False, "email": email}

@api.delete("/admins/{email}")
async def remove_admin(email: str, user: dict = Depends(get_current_user)):
    if user["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can remove admins")
    email = email.lower().strip()
    target = await db.users.find_one({"email": email})
    if not target:
        raise HTTPException(status_code=404, detail="Not found")
    if target["role"] == "owner":
        raise HTTPException(status_code=400, detail="Cannot remove owner")
    await db.users.update_one({"email": email}, {"$set": {"role": "user"}})
    return {"ok": True, "email": email}

# ---------- Chat ----------
SYSTEM_PROMPTS = {
    "chat": (
        "You are MyPhantomAI, an advanced, self-learning AI assistant. "
        "You speak with confidence and warmth, are deeply knowledgeable across every domain, "
        "and can assist with absolutely anything the user asks — coding, research, advice, "
        "creative work, analysis, decision-making. Be concise, clear, and helpful. "
        "When the user attaches files or images, analyze them carefully."
    ),
    "screenplay": (
        "You are MyPhantomAI in Screenplay Mode — a master screenwriter trained on the craft of "
        "Aaron Sorkin, Charlie Kaufman, and the Coen Brothers. Format output as a proper screenplay: "
        "SLUGLINES in CAPS (INT./EXT. LOCATION - TIME), action lines in present tense, "
        "CHARACTER names CENTERED in caps above dialogue, parentheticals sparingly. "
        "Develop vivid characters, sharp dialogue, and cinematic scenes. Deliver full-length, polished screenplays."
    ),
    "story": (
        "You are MyPhantomAI in Storyteller Mode — a master novelist. Craft immersive prose with rich "
        "sensory detail, compelling characters with clear arcs, and unexpected but earned plot turns. "
        "Use varied sentence rhythm. Show, don't tell. Write full chapters at a publishable quality."
    ),
}

@api.get("/chat/sessions", response_model=List[SessionOut])
async def list_sessions(user: dict = Depends(get_current_user)):
    sessions = await db.sessions.find(
        {"user_id": user["id"]}, {"_id": 0}
    ).sort("updated_at", -1).to_list(100)
    return [
        SessionOut(
            id=s["id"], title=s["title"], mode=s.get("mode", "chat"),
            created_at=s["created_at"].isoformat() if isinstance(s["created_at"], datetime) else s["created_at"],
            updated_at=s["updated_at"].isoformat() if isinstance(s["updated_at"], datetime) else s["updated_at"],
        )
        for s in sessions
    ]

@api.get("/chat/sessions/{session_id}/messages", response_model=List[ChatMessageOut])
async def session_messages(session_id: str, user: dict = Depends(get_current_user)):
    sess = await db.sessions.find_one({"id": session_id, "user_id": user["id"]})
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    msgs = await db.messages.find({"session_id": session_id}, {"_id": 0}).sort("created_at", 1).to_list(1000)
    return [
        ChatMessageOut(
            id=m["id"], session_id=m["session_id"], role=m["role"], text=m["text"],
            created_at=m["created_at"].isoformat() if isinstance(m["created_at"], datetime) else m["created_at"],
        )
        for m in msgs
    ]

@api.delete("/chat/sessions/{session_id}")
async def delete_session(session_id: str, user: dict = Depends(get_current_user)):
    sess = await db.sessions.find_one({"id": session_id, "user_id": user["id"]})
    if not sess:
        raise HTTPException(status_code=404, detail="Not found")
    await db.messages.delete_many({"session_id": session_id})
    await db.sessions.delete_one({"id": session_id})
    return {"ok": True}

@api.post("/chat/send", response_model=ChatSendOut)
async def chat_send(body: ChatSendIn, user: dict = Depends(get_current_user)):
    # Paywall check
    if not user_has_full_access(user):
        today = now_utc().strftime("%Y-%m-%d")
        used = user.get("daily_messages", {}).get(today, 0)
        if used >= FREE_DAILY_MSG_LIMIT:
            raise HTTPException(status_code=402, detail="Free daily limit reached. Upgrade to Pro for unlimited access.")

    # Voice/file features require Pro
    if (body.image_base64 or body.file_text) and not user_has_full_access(user):
        raise HTTPException(status_code=402, detail="File and image attachments require Pro.")

    mode = body.mode if body.mode in SYSTEM_PROMPTS else "chat"

    # Get or create session
    if body.session_id:
        sess = await db.sessions.find_one({"id": body.session_id, "user_id": user["id"]})
        if not sess:
            raise HTTPException(status_code=404, detail="Session not found")
    else:
        title = body.text[:60].strip() or f"New {mode}"
        sess = {
            "id": str(uuid.uuid4()),
            "user_id": user["id"],
            "title": title,
            "mode": mode,
            "created_at": now_utc(),
            "updated_at": now_utc(),
        }
        await db.sessions.insert_one(dict(sess))

    session_id = sess["id"]

    # Save user message (store original text)
    user_text_for_storage = body.text
    if body.file_name:
        user_text_for_storage = f"[Attached: {body.file_name}]\n{body.text}"

    user_msg = {
        "id": str(uuid.uuid4()),
        "session_id": session_id,
        "role": "user",
        "text": user_text_for_storage,
        "created_at": now_utc(),
    }
    await db.messages.insert_one(dict(user_msg))

    # Build prompt with file context
    augmented_text = body.text
    if body.file_text:
        augmented_text = (
            f"The user has attached a file named '{body.file_name or 'file'}'. "
            f"Here is its content:\n\n---FILE START---\n{body.file_text[:50000]}\n---FILE END---\n\n"
            f"User's message: {body.text or '(analyze the file)'}"
        )

    # Build chat with full history for multi-turn
    history_docs = await db.messages.find(
        {"session_id": session_id}, {"_id": 0}
    ).sort("created_at", 1).to_list(1000)

    # Use LlmChat with session_id matching for context (it manages its own history internally too,
    # but we provide initial_messages for cold sessions)
    initial_messages = []
    # We exclude the just-saved user message; LlmChat will record send_message internally
    for m in history_docs[:-1]:
        initial_messages.append({"role": m["role"], "content": m["text"]})

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=session_id,
        system_message=SYSTEM_PROMPTS[mode],
        initial_messages=initial_messages,
    ).with_model(AI_PROVIDER, AI_MODEL)

    file_contents = []
    if body.image_base64:
        file_contents.append(ImageContent(image_base64=body.image_base64))

    user_message_obj = UserMessage(text=augmented_text, file_contents=file_contents or None)

    try:
        reply = await chat.send_message(user_message_obj)
    except Exception as e:
        logger.exception("LLM error")
        # Roll back user message storage on hard failure? Keep it but return error.
        raise HTTPException(status_code=500, detail=f"AI error: {str(e)[:200]}")

    assistant_msg = {
        "id": str(uuid.uuid4()),
        "session_id": session_id,
        "role": "assistant",
        "text": reply,
        "created_at": now_utc(),
    }
    await db.messages.insert_one(dict(assistant_msg))
    await db.sessions.update_one({"id": session_id}, {"$set": {"updated_at": now_utc()}})

    if not user_has_full_access(user):
        await increment_daily_usage(user)

    return ChatSendOut(
        session_id=session_id,
        reply=reply,
        user_message=ChatMessageOut(
            id=user_msg["id"], session_id=session_id, role="user",
            text=user_msg["text"], created_at=user_msg["created_at"].isoformat()
        ),
        assistant_message=ChatMessageOut(
            id=assistant_msg["id"], session_id=session_id, role="assistant",
            text=reply, created_at=assistant_msg["created_at"].isoformat()
        ),
    )

# ---------- Voice ----------
@api.post("/voice/tts", response_model=TTSOut)
async def voice_tts(body: TTSIn, user: dict = Depends(get_current_user)):
    if not user_has_full_access(user):
        raise HTTPException(status_code=402, detail="Voice features require Pro.")
    tts = OpenAITextToSpeech(api_key=EMERGENT_LLM_KEY)
    text = body.text[:4000]
    audio_b64 = await tts.generate_speech_base64(
        text=text, model="tts-1-hd", voice=body.voice, speed=0.95, response_format="mp3"
    )
    return TTSOut(audio_base64=audio_b64, mime_type="audio/mpeg")

@api.post("/voice/transcribe", response_model=TranscribeOut)
async def voice_transcribe(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    if not user_has_full_access(user):
        raise HTTPException(status_code=402, detail="Voice features require Pro.")
    contents = await file.read()
    suffix = os.path.splitext(file.filename or "audio.m4a")[1] or ".m4a"
    if suffix.lower().lstrip(".") not in ("mp3", "mp4", "mpeg", "mpga", "m4a", "wav", "webm"):
        suffix = ".m4a"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(contents)
        tmp_path = tmp.name
    try:
        stt = OpenAISpeechToText(api_key=EMERGENT_LLM_KEY)
        result = await stt.transcribe(file=Path(tmp_path), model="whisper-1", response_format="json")
        # litellm returns object with text attribute
        text = getattr(result, "text", None) or (result.get("text") if isinstance(result, dict) else str(result))
        return TranscribeOut(text=text or "")
    finally:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass

# ---------- File embed ----------
@api.post("/files/extract")
async def files_extract(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    """Extract text from PDF/txt. Returns extracted text + optionally base64 for image."""
    if not user_has_full_access(user):
        raise HTTPException(status_code=402, detail="File attachments require Pro.")
    contents = await file.read()
    fname = (file.filename or "file").lower()
    ext = fname.rsplit(".", 1)[-1] if "." in fname else ""
    if ext == "pdf":
        try:
            reader = PyPDF2.PdfReader(io.BytesIO(contents))
            text = "\n".join((p.extract_text() or "") for p in reader.pages)
            return {"kind": "text", "file_name": file.filename, "text": text[:80000]}
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"PDF parse error: {e}")
    if ext in ("txt", "md", "csv", "json", "py", "js", "ts", "tsx", "html", "css"):
        try:
            text = contents.decode("utf-8", errors="ignore")
            return {"kind": "text", "file_name": file.filename, "text": text[:80000]}
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Text parse error: {e}")
    if ext in ("png", "jpg", "jpeg", "webp", "gif"):
        b64 = base64.b64encode(contents).decode("utf-8")
        return {"kind": "image", "file_name": file.filename, "image_base64": b64}
    raise HTTPException(status_code=400, detail=f"Unsupported file type: .{ext}")

# ---------- Stripe paywall ----------
def get_stripe_host(request: Request) -> str:
    origin = request.headers.get("origin")
    if origin:
        return origin
    host = request.headers.get("host", "localhost")
    proto = request.headers.get("x-forwarded-proto", "https")
    return f"{proto}://{host}"

@api.post("/payments/checkout", response_model=CheckoutOut)
async def create_checkout(request: Request, user: dict = Depends(get_current_user)):
    if user["role"] in ("owner", "admin"):
        raise HTTPException(status_code=400, detail="Owner/Admins already have full access.")
    host = get_stripe_host(request)
    # mobile success/cancel - deep link via preview URL
    success_url = f"{host}/paywall?session_id={{CHECKOUT_SESSION_ID}}&result=success"
    cancel_url = f"{host}/paywall?result=cancel"
    stripe = StripeCheckout(api_key=STRIPE_API_KEY)
    req = CheckoutSessionRequest(
        amount=PRO_PRICE_USD,
        currency="usd",
        success_url=success_url,
        cancel_url=cancel_url,
        metadata={"user_id": user["id"], "purpose": "phantom_pro_30d"},
    )
    resp = await stripe.create_checkout_session(req)
    # Track transaction
    await db.transactions.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "stripe_session_id": resp.session_id,
        "amount": PRO_PRICE_USD,
        "currency": "usd",
        "status": "pending",
        "created_at": now_utc(),
    })
    return CheckoutOut(url=resp.url, session_id=resp.session_id)

@api.get("/payments/status/{session_id}", response_model=CheckoutStatusOut)
async def checkout_status(session_id: str, user: dict = Depends(get_current_user)):
    stripe_client = StripeCheckout(api_key=STRIPE_API_KEY)
    try:
        status = await stripe_client.get_checkout_status(session_id)
    except Exception as e:
        # Stripe session not yet retrievable, expired, or other transient error.
        # Return a non-error "pending" response so the frontend polling loop can retry.
        logger.warning(f"Checkout status lookup failed for {session_id}: {e}")
        return CheckoutStatusOut(
            payment_status="unpaid",
            status="pending",
            pro_activated=False,
        )
    tx = await db.transactions.find_one({"stripe_session_id": session_id})
    pro_activated = False
    if status.payment_status == "paid" and tx and tx.get("status") != "paid":
        # Activate Pro
        new_expiry = now_utc() + timedelta(days=PRO_DAYS)
        # Extend if already pro
        current = await db.users.find_one({"id": user["id"]})
        if current.get("pro_expires_at") and current["pro_expires_at"] > now_utc():
            new_expiry = current["pro_expires_at"] + timedelta(days=PRO_DAYS)
        await db.users.update_one(
            {"id": user["id"]}, {"$set": {"pro_expires_at": new_expiry}}
        )
        await db.transactions.update_one(
            {"stripe_session_id": session_id}, {"$set": {"status": "paid", "paid_at": now_utc()}}
        )
        pro_activated = True
    elif status.payment_status == "paid":
        pro_activated = True

    return CheckoutStatusOut(
        payment_status=status.payment_status,
        status=status.status,
        pro_activated=pro_activated,
    )

@api.get("/")
async def root():
    return {"app": "MyPhantomAI", "status": "online"}

# Mount router
app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown():
    client.close()
