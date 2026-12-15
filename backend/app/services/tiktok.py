import asyncio
from dataclasses import dataclass
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from typing import Optional
from urllib.parse import urlparse

import httpx
import yt_dlp


TIKTOK_HOST_PATTERN = re.compile(r"(^|\.)tiktok\.com$", re.IGNORECASE)


@dataclass
class DownloadedMedia:
    data: bytes
    mime_type: str
    title: Optional[str] = None
    author: Optional[str] = None
    duration: Optional[float] = None
    source_method: str = "tikwm"


def validate_tiktok_url(url: str) -> str:
    cleaned = url.strip()
    if not cleaned.startswith(("http://", "https://")):
        cleaned = "https://" + cleaned
    parsed = urlparse(cleaned)
    if not parsed.hostname or not TIKTOK_HOST_PATTERN.search(parsed.hostname):
        raise ValueError(
            "Link không hợp lệ. Vui lòng dán link video từ TikTok "
            "(ví dụ: https://www.tiktok.com/... hoặc https://vt.tiktok.com/...)."
        )
    return cleaned


def _extract_audio_with_ffmpeg(input_path: Path, output_path: Path) -> bool:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return False
    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(input_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-b:a",
        "64k",
        str(output_path),
    ]
    result = subprocess.run(
        cmd,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=90,
        check=False,
    )
    return result.returncode == 0 and output_path.exists() and output_path.stat().st_size > 0


async def _download_via_tikwm(url: str) -> DownloadedMedia:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept": "application/json",
    }
    async with httpx.AsyncClient(timeout=45.0, follow_redirects=True, headers=headers) as client:
        resp = await client.post("https://www.tikwm.com/api/", data={"url": url, "hd": 0})
        resp.raise_for_status()
        payload = resp.json()

        if payload.get("code") != 0 or not payload.get("data"):
            msg = payload.get("msg") or "TikWM không thể lấy thông tin video."
            raise RuntimeError(msg)

        info = payload["data"]
        # Use 'play' (full video without watermark) so we always capture the actual spoken voiceover
        media_url = info.get("play") or info.get("wmplay") or info.get("music")
        if not media_url:
            raise RuntimeError("Không tìm thấy đường dẫn video/audio từ TikTok.")
        if media_url.startswith("/"):
            media_url = "https://www.tikwm.com" + media_url

        media_resp = await client.get(media_url)
        media_resp.raise_for_status()
        raw_bytes = media_resp.content
        if not raw_bytes:
            raise RuntimeError("File tải về từ TikTok bị rỗng.")

        title = info.get("title")
        author_obj = info.get("author") or {}
        author = author_obj.get("nickname") or author_obj.get("unique_id")
        duration = info.get("duration")

        with tempfile.TemporaryDirectory() as tmpdir:
            video_path = Path(tmpdir) / "tiktok_video.mp4"
            audio_path = Path(tmpdir) / "tiktok_audio.mp3"
            video_path.write_bytes(raw_bytes)

            if _extract_audio_with_ffmpeg(video_path, audio_path):
                return DownloadedMedia(
                    data=audio_path.read_bytes(),
                    mime_type="audio/mpeg",
                    title=title,
                    author=author,
                    duration=float(duration) if duration is not None else None,
                    source_method="tikwm+ffmpeg",
                )

        content_type = media_resp.headers.get("content-type", "video/mp4").split(";")[0].strip()
        if not content_type.startswith(("audio/", "video/")):
            content_type = "video/mp4"

        return DownloadedMedia(
            data=raw_bytes,
            mime_type=content_type,
            title=title,
            author=author,
            duration=float(duration) if duration is not None else None,
            source_method="tikwm",
        )


def _download_via_ytdlp_sync(url: str) -> DownloadedMedia:
    with tempfile.TemporaryDirectory() as tmpdir:
        out_template = os.path.join(tmpdir, "media.%(ext)s")
        ffmpeg_available = shutil.which("ffmpeg") is not None

        ydl_opts = {
            "outtmpl": out_template,
            "format": "bestaudio/best",
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "socket_timeout": 30,
        }
        if ffmpeg_available:
            ydl_opts["postprocessors"] = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": "64",
                }
            ]

        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)

        files = [p for p in Path(tmpdir).iterdir() if p.is_file()]
        if not files:
            raise RuntimeError("yt-dlp không tải được file nào từ link TikTok.")

        target_file = files[0]
        ext = target_file.suffix.lower()
        mime_map = {
            ".mp3": "audio/mpeg",
            ".m4a": "audio/mp4",
            ".aac": "audio/aac",
            ".wav": "audio/wav",
            ".ogg": "audio/ogg",
            ".webm": "audio/webm",
            ".mp4": "video/mp4",
        }
        mime_type = mime_map.get(ext, "audio/mpeg")

        return DownloadedMedia(
            data=target_file.read_bytes(),
            mime_type=mime_type,
            title=info.get("title"),
            author=info.get("uploader") or info.get("creator"),
            duration=float(info["duration"]) if info.get("duration") is not None else None,
            source_method="yt-dlp",
        )


async def download_tiktok_media(url: str) -> DownloadedMedia:
    valid_url = validate_tiktok_url(url)
    errors: list[str] = []

    try:
        return await _download_via_tikwm(valid_url)
    except Exception as exc:
        errors.append(f"TikWM: {exc}")

    try:
        return await asyncio.to_thread(_download_via_ytdlp_sync, valid_url)
    except Exception as exc:
        errors.append(f"yt-dlp: {exc}")

    raise RuntimeError(
        "Không thể tải video từ link TikTok này. Bạn có thể thử tải file lên trực tiếp. "
        f"Chi tiết: {' | '.join(errors)}"
    )
