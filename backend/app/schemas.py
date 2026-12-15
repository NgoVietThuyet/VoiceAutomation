from typing import Optional
from pydantic import BaseModel, Field

from app.config import DEFAULT_REWRITE_PROMPT, settings


class VoiceSettingsPayload(BaseModel):
    stability: float = Field(default=0.5, ge=0.0, le=1.0)
    similarity_boost: float = Field(default=0.75, ge=0.0, le=1.0)
    style: float = Field(default=0.35, ge=0.0, le=1.0)
    use_speaker_boost: bool = Field(default=True)
    speed: float = Field(default=1.0, ge=0.7, le=1.2)


class TranscribeUrlRequest(BaseModel):
    tiktok_url: str = Field(..., min_length=8, description="Link video TikTok")
    prompt: str = Field(default=DEFAULT_REWRITE_PROMPT)
    gemini_model: Optional[str] = Field(default=None)
    direct_media_url: Optional[str] = Field(default=None)
    media_title: Optional[str] = Field(default=None)
    media_author: Optional[str] = Field(default=None)
    media_duration: Optional[float] = Field(default=None)


class RewriteTextRequest(BaseModel):
    transcript: str = Field(..., min_length=1)
    prompt: str = Field(default=DEFAULT_REWRITE_PROMPT)
    gemini_model: Optional[str] = Field(default=None)


class TranscribeResponse(BaseModel):
    title: Optional[str] = None
    author: Optional[str] = None
    duration: Optional[float] = None
    source_method: str
    transcript: str
    rewritten_text: str


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=10000)
    voice_id: str = Field(default=settings.elevenlabs_default_voice_id)
    model_id: str = Field(default=settings.elevenlabs_default_model_id)
    voice_settings: VoiceSettingsPayload = Field(default_factory=VoiceSettingsPayload)


class FullPipelineRequest(BaseModel):
    tiktok_url: str = Field(..., min_length=8)
    prompt: str = Field(default=DEFAULT_REWRITE_PROMPT)
    gemini_model: Optional[str] = Field(default=None)
    voice_id: str = Field(default=settings.elevenlabs_default_voice_id)
    model_id: str = Field(default=settings.elevenlabs_default_model_id)
    voice_settings: VoiceSettingsPayload = Field(default_factory=VoiceSettingsPayload)
    direct_media_url: Optional[str] = Field(default=None)
    media_title: Optional[str] = Field(default=None)
    media_author: Optional[str] = Field(default=None)
    media_duration: Optional[float] = Field(default=None)


class FullPipelineResponse(BaseModel):
    title: Optional[str] = None
    author: Optional[str] = None
    duration: Optional[float] = None
    source_method: str
    transcript: str
    rewritten_text: str
    audio_base64: str
    audio_mime_type: str = "audio/mpeg"


class VoiceItem(BaseModel):
    voice_id: str
    name: str
    category: Optional[str] = None
    description: Optional[str] = None
    preview_url: Optional[str] = None


class HealthResponse(BaseModel):
    status: str = "ok"
    has_gemini_key: bool
    has_elevenlabs_key: bool
    default_voice_id: str
    default_model_id: str
    default_gemini_model: str
    default_prompt: str
