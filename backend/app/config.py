from pydantic_settings import BaseSettings, SettingsConfigDict


DEFAULT_REWRITE_PROMPT = (
    "Chuyển file audio này thành text, dùng text đó viết lại cho chuẩn giọng "
    "của adam dominant xưng hô vợ chồng"
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    elevenlabs_api_key: str = ""
    # Adam (Dominant, Firm) default voice ID on ElevenLabs
    elevenlabs_default_voice_id: str = "pNInz6obpgDQGcFmaJgB"
    elevenlabs_default_model_id: str = "eleven_v3"

    allowed_origins: str = (
        "https://voice-automation-tau.vercel.app,"
        "http://localhost:5173,"
        "http://127.0.0.1:5173,"
        "http://localhost:3000"
    )

    @property
    def cors_origins(self) -> list[str]:
        origins = [o.strip() for o in self.allowed_origins.split(",") if o.strip()]
        return origins or ["*"]


settings = Settings()
