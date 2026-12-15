from pathlib import Path
import tempfile
from typing import Optional

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from app.config import DEFAULT_REWRITE_PROMPT, settings


INLINE_BYTE_LIMIT = 15 * 1024 * 1024  # 15 MB


class GeminiRewriteResult(BaseModel):
    transcript: str = Field(
        description="Toàn bộ lời thoại tiếng Việt được gỡ băng chính xác từ file audio/video."
    )
    rewritten_text: str = Field(
        description=(
            "Nội dung tiếng Việt đã viết lại theo đúng yêu cầu prompt của người dùng, "
            "sẵn sàng đưa thẳng vào ElevenLabs Text-to-Speech."
        )
    )


SYSTEM_INSTRUCTION = """Bạn là chuyên gia gỡ băng (Speech-to-Text) tiếng Việt và biên tập kịch bản lồng tiếng chuyên nghiệp cho ElevenLabs v3 (giọng Adam Dominant - trầm ấm, dứt khoát, cuốn hút, đầy uy lực).

QUY TẮC BẮT BUỘC:
1. Chỉ sử dụng TIẾNG VIỆT cho lời thoại, KHÔNG dịch lời thoại sang ngôn ngữ khác.
2. Trường `transcript`: Chép lại chính xác, đầy đủ lời nói trong audio/video gốc bằng tiếng Việt chuẩn chính tả.
3. Trường `rewritten_text`: Thực hiện đúng yêu cầu trong prompt của người dùng trên nội dung vừa gỡ băng, VÀ CHÈN THẺ CẢM XÚC (Audio Tags) chuẩn ElevenLabs v3 vào đầu mỗi câu / đoạn thoại.
4. Quy tắc chèn thẻ cảm xúc ElevenLabs v3 trong `rewritten_text`:
   - Đặt thẻ cảm xúc bằng tiếng Anh trong dấu ngoặc vuông `[...]` ở đầu mỗi đoạn/câu, cách lời thoại tiếng Việt bởi 1 dấu cách.
   - Tách từng đoạn thoại bằng 1 dòng trống để dễ đọc và ngắt nhịp rõ ràng.
   - Chọn thẻ cảm xúc tự nhiên, phù hợp với ngữ cảnh và sắc thái giọng Adam Dominant (ví dụ: `[questioning]`, `[dramatically]`, `[concerned]`, `[confidently]`, `[reassuringly]`, `[explaining]`, `[pleased]`, `[encouragingly]`, `[warmly]`, `[firmly]`, `[seriously]`, `[gently]`, `[whispers]`, `[sighs]`, `[chuckles]`, `[affectionately]`, `[calmly]`).
   - Ví dụ định dạng chuẩn:
     [questioning] Tại sao ngày nào vợ cũng tẩy trang mà da vẫn lên mụn ẩn?

     [dramatically] Vì lỗ chân lông đang phát tín hiệu SOS do chọn sai nước tẩy trang rồi.

     [confidently] Giải pháp nằm ngay ở đây, chồng tìm sẵn cho vợ rồi.

     [encouragingly] Muốn da sạch sâu không khô căng, dùng ngay chai này nhé.
5. Định dạng SẠCH để đưa thẳng vào ElevenLabs v3:
   - KHÔNG viết lời mở đầu hay giải thích (ví dụ: không viết "Dưới đây là bản viết lại:", "Kịch bản:", v.v.).
   - KHÔNG dùng ký tự markdown (*, **, #, -, >).
   - Chỉ dùng dấu ngoặc vuông `[emotion]` cho thẻ cảm xúc ElevenLabs v3 và dấu câu tự nhiên của tiếng Việt (., ?, !, ...).
"""


def _get_client(api_key: Optional[str]) -> genai.Client:
    key = (api_key or "").strip() or settings.gemini_api_key.strip()
    if not key:
        raise ValueError(
            "Thiếu Gemini API Key. Hãy cấu hình GEMINI_API_KEY trên Render "
            "hoặc nhập API Key trong phần Cài đặt trên giao diện."
        )
    return genai.Client(api_key=key)


def transcribe_and_rewrite_media(
    media_bytes: bytes,
    mime_type: str,
    user_prompt: str = DEFAULT_REWRITE_PROMPT,
    api_key: Optional[str] = None,
    model_name: Optional[str] = None,
) -> GeminiRewriteResult:
    client = _get_client(api_key)
    model = (model_name or "").strip() or settings.gemini_model
    prompt_text = (user_prompt or "").strip() or DEFAULT_REWRITE_PROMPT

    instruction_prompt = (
        f"Yêu cầu của người dùng:\n{prompt_text}\n\n"
        "Hãy trả về JSON với đúng 2 trường `transcript` (bản gỡ băng gốc tiếng Việt) và "
        "`rewritten_text` (bản viết lại giọng Adam Dominant kèm thẻ cảm xúc `[emotion]` "
        "chuẩn ElevenLabs v3 ở đầu mỗi đoạn, tách nhau bằng dòng trống, sẵn sàng đọc TTS ngay)."
    )

    uploaded_file = None
    try:
        if len(media_bytes) <= INLINE_BYTE_LIMIT:
            media_part = types.Part.from_bytes(data=media_bytes, mime_type=mime_type)
            contents = [media_part, instruction_prompt]
        else:
            suffix = ".mp3" if "audio" in mime_type else ".mp4"
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                tmp.write(media_bytes)
                tmp_path = Path(tmp.name)
            try:
                uploaded_file = client.files.upload(file=str(tmp_path))
            finally:
                tmp_path.unlink(missing_ok=True)
            contents = [uploaded_file, instruction_prompt]

        response = client.models.generate_content(
            model=model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_schema=GeminiRewriteResult,
                temperature=0.6,
            ),
        )

        if response.parsed is not None:
            return response.parsed

        if response.text:
            return GeminiRewriteResult.model_validate_json(response.text)

        raise RuntimeError("Gemini không trả về nội dung hợp lệ.")
    finally:
        if uploaded_file is not None and getattr(uploaded_file, "name", None):
            try:
                client.files.delete(name=uploaded_file.name)
            except Exception:
                pass


def rewrite_only(
    transcript: str,
    user_prompt: str = DEFAULT_REWRITE_PROMPT,
    api_key: Optional[str] = None,
    model_name: Optional[str] = None,
) -> GeminiRewriteResult:
    client = _get_client(api_key)
    model = (model_name or "").strip() or settings.gemini_model
    prompt_text = (user_prompt or "").strip() or DEFAULT_REWRITE_PROMPT

    full_prompt = (
        f"Văn bản gốc (transcript):\n{transcript}\n\n"
        f"Yêu cầu viết lại:\n{prompt_text}\n\n"
        "Hãy giữ nguyên `transcript` đầu vào và tạo `rewritten_text` bằng tiếng Việt "
        "kèm thẻ cảm xúc `[emotion]` chuẩn ElevenLabs v3 ở đầu mỗi câu/đoạn (tách dòng trống), "
        "không chứa markdown hay ghi chú thừa, sẵn sàng đọc bằng ElevenLabs v3."
    )

    response = client.models.generate_content(
        model=model,
        contents=full_prompt,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            response_mime_type="application/json",
            response_schema=GeminiRewriteResult,
            temperature=0.65,
        ),
    )

    if response.parsed is not None:
        return response.parsed
    if response.text:
        return GeminiRewriteResult.model_validate_json(response.text)
    raise RuntimeError("Gemini không trả về kết quả viết lại hợp lệ.")
