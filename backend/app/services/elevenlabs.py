from typing import Optional

import httpx

from app.config import settings
from app.schemas import VoiceItem, VoiceSettingsPayload


ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1"


def _resolve_api_key(api_key: Optional[str]) -> str:
    key = (api_key or "").strip() or settings.elevenlabs_api_key.strip()
    if not key:
        raise ValueError(
            "Thiếu ElevenLabs API Key. Hãy cấu hình ELEVENLABS_API_KEY trên Render "
            "hoặc nhập API Key trong phần Cài đặt trên giao diện."
        )
    return key


async def synthesize_speech(
    text: str,
    voice_id: Optional[str] = None,
    model_id: Optional[str] = None,
    voice_settings: Optional[VoiceSettingsPayload] = None,
    api_key: Optional[str] = None,
) -> bytes:
    key = _resolve_api_key(api_key)
    resolved_voice_id = (voice_id or "").strip() or settings.elevenlabs_default_voice_id
    resolved_model_id = (model_id or "").strip() or settings.elevenlabs_default_model_id
    vs = voice_settings or VoiceSettingsPayload()

    url = f"{ELEVENLABS_BASE_URL}/text-to-speech/{resolved_voice_id}"
    headers = {
        "xi-api-key": key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": text.strip(),
        "model_id": resolved_model_id,
        "voice_settings": {
            "stability": vs.stability,
            "similarity_boost": vs.similarity_boost,
            "style": vs.style,
            "use_speaker_boost": vs.use_speaker_boost,
            "speed": vs.speed,
        },
    }

    async with httpx.AsyncClient(timeout=120.0) as client:
        resp = await client.post(
            url,
            params={"output_format": "mp3_44100_128"},
            headers=headers,
            json=payload,
        )

    if resp.status_code >= 400:
        detail = resp.text
        try:
            err_json = resp.json()
            if isinstance(err_json.get("detail"), dict):
                detail = err_json["detail"].get("message") or str(err_json["detail"])
            elif err_json.get("detail"):
                detail = str(err_json["detail"])
        except Exception:
            pass
        raise RuntimeError(f"ElevenLabs lỗi ({resp.status_code}): {detail}")

    return resp.content


async def list_voices(api_key: Optional[str] = None) -> list[VoiceItem]:
    key = _resolve_api_key(api_key)
    headers = {
        "xi-api-key": key,
        "Accept": "application/json",
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.get(f"{ELEVENLABS_BASE_URL}/voices", headers=headers)

    if resp.status_code >= 400:
        raise RuntimeError(f"Không lấy được danh sách giọng ElevenLabs ({resp.status_code}): {resp.text}")

    data = resp.json()
    voices: list[VoiceItem] = []
    for item in data.get("voices", []):
        voices.append(
            VoiceItem(
                voice_id=item.get("voice_id", ""),
                name=item.get("name", "Unknown"),
                category=item.get("category"),
                description=item.get("description"),
                preview_url=item.get("preview_url"),
            )
        )
    return voices
