from __future__ import annotations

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

from curl_cffi import requests as cffi_requests
import yt_dlp

try:
    from yt_dlp.networking.impersonate import ImpersonateTarget
except Exception:
    ImpersonateTarget = None  # type: ignore


TIKTOK_HOST_PATTERN = re.compile(r"(^|\.)tiktok\.com$", re.IGNORECASE)
ALLOWED_CDN_PATTERN = re.compile(
    r"(tiktokcdn[-a-z0-9]*\.com|tikwm\.com|tiktokv\.com|muscdn\.com|byteoversea\.com|ibytedtos\.com|tiktok\.com)$",
    re.IGNORECASE,
)


def _download_direct_media_sync(
    direct_url: str,
    title: Optional[str] = None,
    author: Optional[str] = None,
    duration: Optional[float] = None,
) -> DownloadedMedia:
    parsed = urlparse(direct_url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Direct media URL không hợp lệ.")
    if not ALLOWED_CDN_PATTERN.search(parsed.hostname):
        raise ValueError(f"Host không được phép: {parsed.hostname}")

    resp = cffi_requests.get(
        direct_url.strip(),
        impersonate="chrome",
        timeout=45,
        headers={"Referer": "https://www.tiktok.com/"},
    )
    resp.raise_for_status()
    raw_bytes = resp.content
    if not raw_bytes:
        raise RuntimeError("File video tải từ CDN bị rỗng.")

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
                duration=duration,
                source_method="browser-tikwm+ffmpeg",
            )

    content_type = resp.headers.get("content-type", "video/mp4").split(";")[0].strip()
    if not content_type.startswith(("audio/", "video/")):
        content_type = "video/mp4"

    return DownloadedMedia(
        data=raw_bytes,
        mime_type=content_type,
        title=title,
        author=author,
        duration=duration,
        source_method="browser-tikwm",
    )


async def download_direct_media_url(
    direct_url: str,
    title: Optional[str] = None,
    author: Optional[str] = None,
    duration: Optional[float] = None,
) -> DownloadedMedia:
    return await asyncio.to_thread(
        _download_direct_media_sync, direct_url, title, author, duration
    )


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


def _download_via_tikwm_sync(
    url: str,
    impersonate: str = "chrome",
    method: str = "post",
) -> DownloadedMedia:
    headers = {
        "Accept": "application/json, text/plain, */*",
        "Origin": "https://www.tikwm.com",
        "Referer": "https://www.tikwm.com/",
    }
    if method == "post":
        resp = cffi_requests.post(
            "https://www.tikwm.com/api/",
            data={"url": url, "hd": 0},
            headers=headers,
            impersonate=impersonate,
            timeout=30,
        )
    else:
        resp = cffi_requests.get(
            "https://www.tikwm.com/api/",
            params={"url": url, "hd": 0},
            headers=headers,
            impersonate=impersonate,
            timeout=30,
        )
    resp.raise_for_status()
    payload = resp.json()

    if payload.get("code") != 0 or not payload.get("data"):
        msg = payload.get("msg") or "TikWM không thể lấy thông tin video."
        raise RuntimeError(msg)

    info = payload["data"]
    # Always prioritize 'play' / 'wmplay' (actual video containing spoken voiceover).
    # Only use 'music' if this is a photo slideshow (has 'images') with no video stream.
    media_url = info.get("play") or info.get("wmplay")
    if not media_url and info.get("images"):
        media_url = info.get("music")
    if not media_url:
        raise RuntimeError("Không tìm thấy luồng video có giọng nói từ TikTok.")
    if media_url.startswith("/"):
        media_url = "https://www.tikwm.com" + media_url

    media_resp = cffi_requests.get(media_url, impersonate=impersonate, timeout=45)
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
                source_method=f"tikwm({impersonate})+ffmpeg",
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
        source_method=f"tikwm({impersonate})",
    )


def _download_via_ytdlp_sync(url: str, use_impersonate: bool = True) -> DownloadedMedia:
    with tempfile.TemporaryDirectory() as tmpdir:
        out_template = os.path.join(tmpdir, "media.%(ext)s")
        ffmpeg_available = shutil.which("ffmpeg") is not None

        # Strictly require a video stream (vcodec!=none) so we never accidentally
        # download only TikTok's background music track instead of the spoken voiceover.
        ydl_opts: dict[str, object] = {
            "outtmpl": out_template,
            "format": "best[vcodec!=none]",
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "socket_timeout": 30,
        }
        if use_impersonate and ImpersonateTarget is not None:
            ydl_opts["impersonate"] = ImpersonateTarget.from_str("chrome")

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
            raise RuntimeError("yt-dlp không tải được luồng video nào từ link TikTok.")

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
        mime_type = mime_map.get(ext, "video/mp4")

        return DownloadedMedia(
            data=target_file.read_bytes(),
            mime_type=mime_type,
            title=info.get("title"),
            author=info.get("uploader") or info.get("creator"),
            duration=float(info["duration"]) if info.get("duration") is not None else None,
            source_method="yt-dlp+chrome" if use_impersonate else "yt-dlp",
        )


async def download_tiktok_media(url: str) -> DownloadedMedia:
    valid_url = validate_tiktok_url(url)
    errors: list[str] = []

    # 1. Primary: TikWM via curl_cffi (Chrome TLS impersonation) — always returns full video with spoken voiceover
    try:
        return await asyncio.to_thread(_download_via_tikwm_sync, valid_url, "chrome", "post")
    except Exception as exc:
        errors.append(f"TikWM(chrome): {exc}")

    # 2. Fallback: TikWM GET with Safari TLS impersonation
    try:
        return await asyncio.to_thread(_download_via_tikwm_sync, valid_url, "safari", "get")
    except Exception as exc:
        errors.append(f"TikWM(safari): {exc}")

    # 3. Fallback: yt-dlp (video stream only, never background-music-only track)
    try:
        return await asyncio.to_thread(_download_via_ytdlp_sync, valid_url, True)
    except Exception as exc:
        errors.append(f"yt-dlp(chrome): {exc}")

    raise RuntimeError(
        "Không thể tải video có giọng nói từ link TikTok này. Bạn có thể chuyển sang tab 'Tải file lên' để dùng dự phòng. "
        f"Chi tiết: {' | '.join(errors)}"
    )
