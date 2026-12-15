import asyncio
import base64
from typing import Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from app.config import DEFAULT_REWRITE_PROMPT, settings
from app.schemas import (
    FullPipelineRequest,
    FullPipelineResponse,
    HealthResponse,
    RewriteTextRequest,
    TranscribeResponse,
    TranscribeUrlRequest,
    TTSRequest,
    VoiceItem,
)
from app.services.elevenlabs import list_voices, synthesize_speech
from app.services.gemini import rewrite_only, transcribe_and_rewrite_media
from app.services.tiktok import download_direct_media_url, download_tiktok_media


app = FastAPI(
    title="VoiceAutomation API",
    description="TikTok -> Gemini STT & Rewrite (Adam Dominant) -> ElevenLabs TTS",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"^https://voice-automation.*\.vercel\.app$",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", tags=["System"])
def root():
    return {"message": "VoiceAutomation API is running. Visit /docs for Swagger UI."}


@app.get("/api/health", response_model=HealthResponse, tags=["System"])
def health_check():
    return HealthResponse(
        status="ok",
        has_gemini_key=bool(settings.gemini_api_key.strip()),
        has_elevenlabs_key=bool(settings.elevenlabs_api_key.strip()),
        default_voice_id=settings.elevenlabs_default_voice_id,
        default_model_id=settings.elevenlabs_default_model_id,
        default_gemini_model=settings.gemini_model,
        default_prompt=DEFAULT_REWRITE_PROMPT,
    )


async def _resolve_media(
    tiktok_url: str,
    direct_media_url: Optional[str],
    title: Optional[str],
    author: Optional[str],
    duration: Optional[float],
):
    direct_error: Optional[str] = None
    if direct_media_url:
        try:
            return await download_direct_media_url(
                direct_url=direct_media_url,
                title=title,
                author=author,
                duration=duration,
            )
        except Exception as exc:
            direct_error = f"DirectCDN: {exc}"
    try:
        return await download_tiktok_media(tiktok_url)
    except Exception as exc:
        if direct_error:
            raise RuntimeError(f"{direct_error} | {exc}") from exc
        raise


@app.post("/api/transcribe-url", response_model=TranscribeResponse, tags=["Pipeline"])
async def transcribe_from_tiktok_url(
    body: TranscribeUrlRequest,
    x_gemini_api_key: Optional[str] = Header(default=None),
):
    try:
        media = await _resolve_media(
            tiktok_url=body.tiktok_url,
            direct_media_url=body.direct_media_url,
            title=body.media_title,
            author=body.media_author,
            duration=body.media_duration,
        )
        result = await asyncio.to_thread(
            transcribe_and_rewrite_media,
            media_bytes=media.data,
            mime_type=media.mime_type,
            user_prompt=body.prompt,
            api_key=x_gemini_api_key,
            model_name=body.gemini_model,
        )
        return TranscribeResponse(
            title=media.title,
            author=media.author,
            duration=media.duration,
            source_method=media.source_method,
            transcript=result.transcript,
            rewritten_text=result.rewritten_text,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/transcribe-file", response_model=TranscribeResponse, tags=["Pipeline"])
async def transcribe_from_uploaded_file(
    file: UploadFile = File(...),
    prompt: str = Form(default=DEFAULT_REWRITE_PROMPT),
    gemini_model: Optional[str] = Form(default=None),
    x_gemini_api_key: Optional[str] = Header(default=None),
):
    try:
        raw_bytes = await file.read()
        if not raw_bytes:
            raise ValueError("File tải lên bị rỗng.")
        if len(raw_bytes) > 50 * 1024 * 1024:
            raise ValueError("File quá lớn (giới hạn tối đa 50MB).")

        mime_type = file.content_type or "audio/mpeg"
        result = await asyncio.to_thread(
            transcribe_and_rewrite_media,
            media_bytes=raw_bytes,
            mime_type=mime_type,
            user_prompt=prompt,
            api_key=x_gemini_api_key,
            model_name=gemini_model,
        )
        return TranscribeResponse(
            title=file.filename,
            author="Upload trực tiếp",
            duration=None,
            source_method="upload",
            transcript=result.transcript,
            rewritten_text=result.rewritten_text,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/rewrite", response_model=TranscribeResponse, tags=["Pipeline"])
async def rewrite_transcript_endpoint(
    body: RewriteTextRequest,
    x_gemini_api_key: Optional[str] = Header(default=None),
):
    try:
        result = await asyncio.to_thread(
            rewrite_only,
            transcript=body.transcript,
            user_prompt=body.prompt,
            api_key=x_gemini_api_key,
            model_name=body.gemini_model,
        )
        return TranscribeResponse(
            title=None,
            author=None,
            duration=None,
            source_method="rewrite",
            transcript=body.transcript,
            rewritten_text=result.rewritten_text,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/tts", tags=["ElevenLabs"])
async def text_to_speech_endpoint(
    body: TTSRequest,
    x_elevenlabs_api_key: Optional[str] = Header(default=None),
):
    try:
        audio_bytes = await synthesize_speech(
            text=body.text,
            voice_id=body.voice_id,
            model_id=body.model_id,
            voice_settings=body.voice_settings,
            api_key=x_elevenlabs_api_key,
        )
        return Response(
            content=audio_bytes,
            media_type="audio/mpeg",
            headers={"Content-Disposition": 'inline; filename="adam-dominant.mp3"'},
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/pipeline", response_model=FullPipelineResponse, tags=["Pipeline"])
async def full_pipeline_endpoint(
    body: FullPipelineRequest,
    x_gemini_api_key: Optional[str] = Header(default=None),
    x_elevenlabs_api_key: Optional[str] = Header(default=None),
):
    try:
        media = await _resolve_media(
            tiktok_url=body.tiktok_url,
            direct_media_url=body.direct_media_url,
            title=body.media_title,
            author=body.media_author,
            duration=body.media_duration,
        )
        gemini_result = await asyncio.to_thread(
            transcribe_and_rewrite_media,
            media_bytes=media.data,
            mime_type=media.mime_type,
            user_prompt=body.prompt,
            api_key=x_gemini_api_key,
            model_name=body.gemini_model,
        )
        audio_bytes = await synthesize_speech(
            text=gemini_result.rewritten_text,
            voice_id=body.voice_id,
            model_id=body.model_id,
            voice_settings=body.voice_settings,
            api_key=x_elevenlabs_api_key,
        )
        return FullPipelineResponse(
            title=media.title,
            author=media.author,
            duration=media.duration,
            source_method=media.source_method,
            transcript=gemini_result.transcript,
            rewritten_text=gemini_result.rewritten_text,
            audio_base64=base64.b64encode(audio_bytes).decode("ascii"),
            audio_mime_type="audio/mpeg",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/voices", response_model=list[VoiceItem], tags=["ElevenLabs"])
async def get_elevenlabs_voices(
    x_elevenlabs_api_key: Optional[str] = Header(default=None),
):
    try:
        return await list_voices(api_key=x_elevenlabs_api_key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
