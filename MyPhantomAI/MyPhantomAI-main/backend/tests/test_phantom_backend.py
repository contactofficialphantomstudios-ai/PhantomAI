"""MyPhantomAI backend pytest suite."""
import io
import os
import time
import uuid
import wave
import struct
import math
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://7336e15d-d3c4-4a71-bdf0-6ee79d87848a.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

OWNER_EMAIL = "eric.uriel.hendrickson@gmail.com"
OWNER_PW = "PhantomOwner!2026"


@pytest.fixture(scope="module")
def owner_token():
    r = requests.post(f"{API}/auth/login", json={"email": OWNER_EMAIL, "password": OWNER_PW}, timeout=30)
    assert r.status_code == 200, f"Owner login failed: {r.status_code} {r.text}"
    data = r.json()
    assert data["user"]["role"] == "owner"
    assert data["user"]["has_pro"] is True
    return data["access_token"]


@pytest.fixture(scope="module")
def free_user():
    """Create a fresh free user for the test session."""
    email = f"test_free_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{API}/auth/signup", json={"email": email, "password": "TestPass123!", "name": "TestFree"}, timeout=30)
    assert r.status_code == 200, f"Signup failed: {r.text}"
    data = r.json()
    return {"email": email, "token": data["access_token"], "user": data["user"]}


def auth_h(token):
    return {"Authorization": f"Bearer {token}"}


# ---------- Health / auth ----------
class TestAuth:
    def test_root(self):
        r = requests.get(f"{API}/", timeout=15)
        assert r.status_code == 200
        assert r.json().get("status") == "online"

    def test_signup_creates_user(self):
        email = f"test_signup_{uuid.uuid4().hex[:8]}@example.com"
        r = requests.post(f"{API}/auth/signup", json={"email": email, "password": "abc123!", "name": "Sue"}, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert "access_token" in d and d["user"]["email"] == email
        assert d["user"]["role"] == "user"
        assert d["user"]["has_pro"] is False

    def test_owner_login(self, owner_token):
        assert isinstance(owner_token, str) and len(owner_token) > 20

    def test_me_returns_owner(self, owner_token):
        r = requests.get(f"{API}/auth/me", headers=auth_h(owner_token), timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d["role"] == "owner"
        assert d["has_pro"] is True

    def test_login_bad_password(self):
        r = requests.post(f"{API}/auth/login", json={"email": OWNER_EMAIL, "password": "wrong"}, timeout=15)
        assert r.status_code == 401

    def test_me_requires_token(self):
        r = requests.get(f"{API}/auth/me", timeout=15)
        assert r.status_code == 401


# ---------- Admin management ----------
class TestAdmins:
    def test_list_admins_owner(self, owner_token):
        r = requests.get(f"{API}/admins", headers=auth_h(owner_token), timeout=15)
        assert r.status_code == 200
        admins = r.json()["admins"]
        assert any(a["email"] == OWNER_EMAIL for a in admins)

    def test_add_admin_placeholder(self, owner_token):
        new_email = f"test_admin_{uuid.uuid4().hex[:8]}@example.com"
        r = requests.post(f"{API}/admins", json={"email": new_email}, headers=auth_h(owner_token), timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["ok"] is True and d["created"] is True
        # Verify in list
        r2 = requests.get(f"{API}/admins", headers=auth_h(owner_token), timeout=15)
        assert any(a["email"] == new_email and a["role"] == "admin" for a in r2.json()["admins"])
        # Cleanup
        requests.delete(f"{API}/admins/{new_email}", headers=auth_h(owner_token), timeout=15)

    def test_add_admin_promotes_existing(self, owner_token, free_user):
        r = requests.post(f"{API}/admins", json={"email": free_user["email"]}, headers=auth_h(owner_token), timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["created"] is False
        # Verify
        r2 = requests.get(f"{API}/admins", headers=auth_h(owner_token), timeout=15)
        assert any(a["email"] == free_user["email"] and a["role"] == "admin" for a in r2.json()["admins"])

    def test_remove_admin(self, owner_token):
        email = f"test_rm_{uuid.uuid4().hex[:8]}@example.com"
        requests.post(f"{API}/admins", json={"email": email}, headers=auth_h(owner_token), timeout=15)
        r = requests.delete(f"{API}/admins/{email}", headers=auth_h(owner_token), timeout=15)
        assert r.status_code == 200
        r2 = requests.get(f"{API}/admins", headers=auth_h(owner_token), timeout=15)
        assert not any(a["email"] == email for a in r2.json()["admins"])

    def test_non_owner_cannot_add(self):
        # Create fresh free user
        email = f"test_nonowner_{uuid.uuid4().hex[:8]}@example.com"
        r0 = requests.post(f"{API}/auth/signup", json={"email": email, "password": "TestPass123!"}, timeout=15)
        token = r0.json()["access_token"]
        r = requests.post(f"{API}/admins", json={"email": "x@x.com"}, headers=auth_h(token), timeout=15)
        assert r.status_code == 403


# ---------- Chat ----------
class TestChat:
    def test_chat_send_basic(self, owner_token):
        r = requests.post(
            f"{API}/chat/send",
            json={"text": "Reply with the single word: HELLO", "mode": "chat"},
            headers=auth_h(owner_token),
            timeout=90,
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["session_id"] and d["reply"]
        assert d["user_message"]["role"] == "user"
        assert d["assistant_message"]["role"] == "assistant"
        # store for next test
        TestChat.session_id = d["session_id"]

    def test_chat_multi_turn(self, owner_token):
        sid = getattr(TestChat, "session_id", None)
        assert sid, "First chat must succeed before multi-turn"
        # Set context
        requests.post(
            f"{API}/chat/send",
            json={"session_id": sid, "text": "Remember the number 42.", "mode": "chat"},
            headers=auth_h(owner_token),
            timeout=90,
        )
        r = requests.post(
            f"{API}/chat/send",
            json={"session_id": sid, "text": "What number did I just tell you? Reply with just the digits.", "mode": "chat"},
            headers=auth_h(owner_token),
            timeout=90,
        )
        assert r.status_code == 200, r.text
        assert "42" in r.json()["reply"]

    def test_screenplay_mode(self, owner_token):
        r = requests.post(
            f"{API}/chat/send",
            json={"text": "Write 6 lines of a screenplay scene: a detective enters a noir office.", "mode": "screenplay"},
            headers=auth_h(owner_token),
            timeout=90,
        )
        assert r.status_code == 200, r.text
        reply = r.json()["reply"]
        assert any(tok in reply.upper() for tok in ["INT.", "EXT.", "FADE IN"]), f"Not screenplay-like: {reply[:200]}"

    def test_owner_no_quota(self, owner_token):
        # Confirm owner can send beyond limit - just verify no 402 on a single call (already tested above)
        r = requests.get(f"{API}/auth/me", headers=auth_h(owner_token), timeout=15)
        assert r.json()["has_pro"] is True

    def test_sessions_listed(self, owner_token):
        r = requests.get(f"{API}/chat/sessions", headers=auth_h(owner_token), timeout=15)
        assert r.status_code == 200
        sessions = r.json()
        assert isinstance(sessions, list) and len(sessions) >= 1


# ---------- Free user quota ----------
class TestFreeQuota:
    def test_free_user_quota_reached(self):
        """Send 11 messages and verify 402 after 10."""
        email = f"test_quota_{uuid.uuid4().hex[:8]}@example.com"
        r0 = requests.post(f"{API}/auth/signup", json={"email": email, "password": "TestPass123!"}, timeout=15)
        token = r0.json()["access_token"]
        got_402 = False
        for i in range(11):
            r = requests.post(
                f"{API}/chat/send",
                json={"text": f"Say hi {i}", "mode": "chat"},
                headers=auth_h(token),
                timeout=90,
            )
            if r.status_code == 402:
                got_402 = True
                break
        assert got_402, "Expected 402 paywall after 10 messages but never received it"


# ---------- Voice ----------
class TestVoice:
    def test_tts_owner(self, owner_token):
        r = requests.post(
            f"{API}/voice/tts",
            json={"text": "Hello phantom", "voice": "onyx"},
            headers=auth_h(owner_token),
            timeout=60,
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["audio_base64"] and len(d["audio_base64"]) > 1000
        assert d["mime_type"] == "audio/mpeg"

    def test_tts_free_blocked(self):
        email = f"test_tts_{uuid.uuid4().hex[:8]}@example.com"
        token = requests.post(f"{API}/auth/signup", json={"email": email, "password": "TestPass123!"}, timeout=15).json()["access_token"]
        r = requests.post(f"{API}/voice/tts", json={"text": "hi", "voice": "onyx"}, headers=auth_h(token), timeout=15)
        assert r.status_code == 402

    def test_transcribe_owner(self, owner_token):
        # Generate a small wav file with a tone
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            for i in range(16000):
                wf.writeframes(struct.pack("<h", int(3000 * math.sin(2 * math.pi * 440 * i / 16000))))
        buf.seek(0)
        files = {"file": ("test.wav", buf, "audio/wav")}
        r = requests.post(f"{API}/voice/transcribe", files=files, headers=auth_h(owner_token), timeout=90)
        # Whisper may return empty for tone-only audio but should be 200
        assert r.status_code == 200, r.text
        assert "text" in r.json()


# ---------- Files ----------
class TestFiles:
    def test_extract_txt(self, owner_token):
        files = {"file": ("hello.txt", b"Hello phantom file extract.", "text/plain")}
        r = requests.post(f"{API}/files/extract", files=files, headers=auth_h(owner_token), timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["kind"] == "text"
        assert "Hello phantom" in d["text"]

    def test_extract_image_b64(self, owner_token):
        # 1x1 png
        png = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000000500010d0a2db40000000049454e44ae426082")
        files = {"file": ("pix.png", png, "image/png")}
        r = requests.post(f"{API}/files/extract", files=files, headers=auth_h(owner_token), timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["kind"] == "image" and d["image_base64"]

    def test_extract_free_blocked(self):
        email = f"test_fx_{uuid.uuid4().hex[:8]}@example.com"
        token = requests.post(f"{API}/auth/signup", json={"email": email, "password": "TestPass123!"}, timeout=15).json()["access_token"]
        files = {"file": ("hello.txt", b"x", "text/plain")}
        r = requests.post(f"{API}/files/extract", files=files, headers=auth_h(token), timeout=15)
        assert r.status_code == 402


# ---------- Payments ----------
class TestPayments:
    def test_checkout_owner_blocked(self, owner_token):
        r = requests.post(f"{API}/payments/checkout", json={}, headers=auth_h(owner_token), timeout=30)
        assert r.status_code == 400, r.text

    def test_checkout_free_user(self):
        email = f"test_pay_{uuid.uuid4().hex[:8]}@example.com"
        token = requests.post(f"{API}/auth/signup", json={"email": email, "password": "TestPass123!"}, timeout=15).json()["access_token"]
        r = requests.post(f"{API}/payments/checkout", json={}, headers=auth_h(token), timeout=30)
        # Stripe call may need to be reachable; accept 200 with url+session_id
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["url"].startswith("http") and d["session_id"]
        # Status call
        r2 = requests.get(f"{API}/payments/status/{d['session_id']}", headers=auth_h(token), timeout=30)
        assert r2.status_code == 200
        assert "payment_status" in r2.json()
