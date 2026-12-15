# VoiceAutomation — TikTok → Gemini (Adam Dominant) → ElevenLabs TTS

Website tự động hóa toàn bộ quy trình:
1. **Tải video/audio từ link TikTok** (tự động qua TikWM + `ffmpeg`, dự phòng `yt-dlp`, và hỗ trợ tải file trực tiếp).
2. **Gemini Speech-to-Text + Viết lại kịch bản** bằng tiếng Việt theo prompt mặc định:
   > *"Chuyển file audio này thành text, dùng text đó viết lại cho chuẩn giọng của adam dominant xưng hô vợ chồng"*
3. **ElevenLabs Text-to-Speech** đọc bằng giọng **Adam Dominant** (`pNInz6obpgDQGcFmaJgB`), hỗ trợ nghe trực tiếp và tải file `.mp3`.

---

## Cấu trúc thư mục

```text
VoiceAutomation/
├── backend/       # FastAPI (Python) — Deploy lên Render (Docker, có sẵn ffmpeg + yt-dlp)
├── frontend/      # React + Vite + Tailwind CSS — Deploy lên Vercel
└── render.yaml    # Render Blueprint cho Backend
```

---

## 1. Chạy thử trên máy cá nhân (Local)

### Backend
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
# Mở backend/.env và điền GEMINI_API_KEY và ELEVENLABS_API_KEY
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
copy .env.example .env
npm run dev
```
Mở trình duyệt tại `http://localhost:5173`.

---

## 2. Deploy Backend lên Render

1. Đẩy toàn bộ repo này lên GitHub.
2. Vào [Render Dashboard](https://dashboard.render.com/) → **New +** → **Web Service** (hoặc **Blueprint** để dùng luôn `render.yaml`).
3. Chọn repo GitHub của bạn và cấu hình:
   - **Root Directory**: `backend`
   - **Runtime**: `Docker` (Render sẽ dùng `backend/Dockerfile` đã cài sẵn `ffmpeg`)
4. Thêm các **Environment Variables** trên Render:
   - `GEMINI_API_KEY`: API Key lấy tại [Google AI Studio](https://aistudio.google.com/apikey)
   - `ELEVENLABS_API_KEY`: API Key lấy tại [ElevenLabs](https://elevenlabs.io/app/settings/api-keys)
   - `ELEVENLABS_DEFAULT_VOICE_ID`: `pNInz6obpgDQGcFmaJgB` (giọng Adam mặc định, hoặc đổi sang Voice ID khác trong tài khoản của bạn)
   - `ELEVENLABS_DEFAULT_MODEL_ID`: `eleven_multilingual_v2`
   - `ALLOWED_ORIGINS`: URL Vercel của bạn sau khi deploy (ví dụ `https://voice-automation.vercel.app,http://localhost:5173`)
5. Bấm **Deploy**. Sau khi deploy xong, copy URL Backend (ví dụ `https://voice-automation-api.onrender.com`).

---

## 3. Deploy Frontend lên Vercel

1. Vào [Vercel Dashboard](https://vercel.com/) → **Add New Project** → chọn cùng repo GitHub.
2. Cấu hình:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Vite`
3. Thêm **Environment Variable**:
   - `VITE_API_URL`: dán URL Backend Render ở bước trên (ví dụ `https://voice-automation-api.onrender.com`, không có dấu `/` ở cuối).
4. Bấm **Deploy**.
5. Quay lại Render → cập nhật biến `ALLOWED_ORIGINS` thành URL Vercel vừa nhận được để mở CORS.

---

## Mẹo sử dụng tiết kiệm credit ElevenLabs
- Nếu muốn nhanh 1 bước: bấm **Chạy Full Auto (1-Click ra giọng Adam)**.
- Nếu muốn kiểm tra & chỉnh sửa câu chữ trước khi tốn credit ElevenLabs: bấm **Chỉ tách & viết kịch bản**, sửa lại đoạn text ở ô bên phải rồi mới bấm **Tạo giọng Adam Dominant (ElevenLabs)**.
