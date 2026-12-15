import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileAudio,
  History,
  KeyRound,
  Link2,
  Loader2,
  Mic,
  Pencil,
  RefreshCw,
  Settings2,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react'
import {
  API_BASE_URL,
  DEFAULT_ADAM_VOICE_ID,
  DEFAULT_PROMPT,
  type HealthInfo,
  type VoiceItem,
  type VoiceSettings,
  base64ToBlobUrl,
  checkHealth,
  fetchVoices,
  generateSpeech,
  rewriteTranscript,
  runFullPipeline,
  transcribeFromFile,
  transcribeFromUrl,
} from './lib/api'

interface HistoryRecord {
  id: string
  createdAt: string
  title: string
  transcript: string
  rewrittenText: string
  audioUrl: string
}

type InputTab = 'tiktok' | 'upload'
type PipelineStage = 'idle' | 'downloading' | 'rewriting' | 'synthesizing' | 'done'

const STORAGE_KEYS = {
  prompt: 'va_prompt',
  geminiKey: 'va_gemini_key',
  elevenKey: 'va_eleven_key',
  voiceId: 'va_voice_id',
  modelId: 'va_model_id_v3',
  geminiModel: 'va_gemini_model',
}

const QUICK_EMOTION_TAGS = [
  '[questioning]',
  '[dramatically]',
  '[concerned]',
  '[confidently]',
  '[reassuringly]',
  '[explaining]',
  '[pleased]',
  '[encouragingly]',
  '[warmly]',
  '[firmly]',
  '[whispers]',
  '[sighs]',
]

export default function App() {
  // Backend connection state
  const [health, setHealth] = useState<HealthInfo | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [checkingHealth, setCheckingHealth] = useState(true)

  // Input state
  const [inputTab, setInputTab] = useState<InputTab>('tiktok')
  const [tiktokUrl, setTiktokUrl] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Prompt & AI settings
  const [prompt, setPrompt] = useState(
    () => localStorage.getItem(STORAGE_KEYS.prompt) || DEFAULT_PROMPT,
  )
  const [geminiModel, setGeminiModel] = useState(
    () => localStorage.getItem(STORAGE_KEYS.geminiModel) || 'gemini-2.5-flash',
  )
  const [voiceId, setVoiceId] = useState(
    () => localStorage.getItem(STORAGE_KEYS.voiceId) || DEFAULT_ADAM_VOICE_ID,
  )
  const [elevenModelId, setElevenModelId] = useState(
    () => localStorage.getItem(STORAGE_KEYS.modelId) || 'eleven_v3',
  )
  const [scriptViewMode, setScriptViewMode] = useState<'preview' | 'edit'>('edit')
  const scriptTextareaRef = useRef<HTMLTextAreaElement>(null)
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>({
    stability: 0.5,
    similarity_boost: 0.75,
    style: 0.35,
    use_speaker_boost: true,
    speed: 1.0,
  })

  // Optional browser-stored API key overrides
  const [showSettings, setShowSettings] = useState(false)
  const [geminiKey, setGeminiKey] = useState(
    () => localStorage.getItem(STORAGE_KEYS.geminiKey) || '',
  )
  const [elevenLabsKey, setElevenLabsKey] = useState(
    () => localStorage.getItem(STORAGE_KEYS.elevenKey) || '',
  )

  // Voices list from ElevenLabs
  const [voices, setVoices] = useState<VoiceItem[]>([])
  const [loadingVoices, setLoadingVoices] = useState(false)

  // Pipeline outputs
  const [stage, setStage] = useState<PipelineStage>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [videoMeta, setVideoMeta] = useState<{
    title?: string | null
    author?: string | null
    duration?: number | null
    sourceMethod?: string
  } | null>(null)
  const [transcript, setTranscript] = useState('')
  const [rewrittenText, setRewrittenText] = useState('')
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [copiedField, setCopiedField] = useState<string | null>(null)

  // Session history
  const [history, setHistory] = useState<HistoryRecord[]>([])

  const apiKeys = { geminiKey, elevenLabsKey }

  // Persist user preferences
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.prompt, prompt)
  }, [prompt])
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.geminiKey, geminiKey)
  }, [geminiKey])
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.elevenKey, elevenLabsKey)
  }, [elevenLabsKey])
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.voiceId, voiceId)
  }, [voiceId])
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.modelId, elevenModelId)
  }, [elevenModelId])
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.geminiModel, geminiModel)
  }, [geminiModel])

  const loadHealth = async () => {
    setCheckingHealth(true)
    setHealthError(null)
    try {
      const info = await checkHealth()
      setHealth(info)
    } catch (err) {
      setHealth(null)
      setHealthError(
        err instanceof Error ? err.message : 'Không thể kết nối tới Backend.',
      )
    } finally {
      setCheckingHealth(false)
    }
  }

  useEffect(() => {
    loadHealth()
  }, [])

  const isBusy = stage !== 'idle' && stage !== 'done'

  const handleLoadVoices = async () => {
    setLoadingVoices(true)
    setErrorMsg(null)
    try {
      const list = await fetchVoices(apiKeys)
      setVoices(list)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không tải được danh sách giọng.',
      )
    } finally {
      setLoadingVoices(false)
    }
  }

  const pushHistory = (
    title: string,
    origTranscript: string,
    script: string,
    url: string,
  ) => {
    setHistory((prev) => [
      {
        id: crypto.randomUUID(),
        createdAt: new Date().toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        title: title || 'Bản thu giọng Adam',
        transcript: origTranscript,
        rewrittenText: script,
        audioUrl: url,
      },
      ...prev.slice(0, 14),
    ])
  }

  // Step 1+2+3 only (so user can review/edit text before spending ElevenLabs credits)
  const handleExtractAndRewrite = async () => {
    setErrorMsg(null)
    if (inputTab === 'tiktok' && !tiktokUrl.trim()) {
      setErrorMsg('Vui lòng dán link video TikTok trước.')
      return
    }
    if (inputTab === 'upload' && !selectedFile) {
      setErrorMsg('Vui lòng chọn file audio/video từ máy.')
      return
    }

    setStage('downloading')
    try {
      const res =
        inputTab === 'tiktok'
          ? await transcribeFromUrl(tiktokUrl.trim(), prompt, geminiModel, apiKeys)
          : await transcribeFromFile(selectedFile!, prompt, geminiModel, apiKeys)

      setVideoMeta({
        title: res.title,
        author: res.author,
        duration: res.duration,
        sourceMethod: res.source_method,
      })
      setTranscript(res.transcript)
      setRewrittenText(res.rewritten_text)
      setScriptViewMode('preview')
      setStage('done')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Đã xảy ra lỗi khi xử lý.')
      setStage('idle')
    }
  }

  // Re-run Gemini rewrite from existing transcript (no re-download needed)
  const handleRewriteAgain = async () => {
    if (!transcript.trim()) {
      setErrorMsg('Chưa có văn bản gốc (transcript) để viết lại.')
      return
    }
    setErrorMsg(null)
    setStage('rewriting')
    try {
      const res = await rewriteTranscript(transcript, prompt, geminiModel, apiKeys)
      setRewrittenText(res.rewritten_text)
      setScriptViewMode('preview')
      setStage('done')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi viết lại kịch bản.')
      setStage('idle')
    }
  }

  // Step 4 only: Generate ElevenLabs Adam Dominant voice
  const handleGenerateVoice = async () => {
    if (!rewrittenText.trim()) {
      setErrorMsg('Chưa có kịch bản giọng Adam để chuyển thành âm thanh.')
      return
    }
    setErrorMsg(null)
    setStage('synthesizing')
    try {
      const blob = await generateSpeech(
        rewrittenText,
        voiceId,
        elevenModelId,
        voiceSettings,
        apiKeys,
      )
      const url = URL.createObjectURL(blob)
      setAudioUrl(url)
      pushHistory(
        videoMeta?.title || rewrittenText.slice(0, 48),
        transcript,
        rewrittenText,
        url,
      )
      setStage('done')
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi gọi ElevenLabs TTS.',
      )
      setStage('idle')
    }
  }

  // Full Auto 1-Click: TikTok -> Gemini -> ElevenLabs
  const handleFullAuto = async () => {
    setErrorMsg(null)
    if (inputTab === 'upload') {
      if (!selectedFile) {
        setErrorMsg('Vui lòng chọn file audio/video trước.')
        return
      }
      setStage('downloading')
      try {
        const res = await transcribeFromFile(
          selectedFile,
          prompt,
          geminiModel,
          apiKeys,
        )
        setVideoMeta({
          title: res.title,
          author: res.author,
          duration: res.duration,
          sourceMethod: res.source_method,
        })
        setTranscript(res.transcript)
        setRewrittenText(res.rewritten_text)
      setScriptViewMode('preview')

        setStage('synthesizing')
        const blob = await generateSpeech(
          res.rewritten_text,
          voiceId,
          elevenModelId,
          voiceSettings,
          apiKeys,
        )
        const url = URL.createObjectURL(blob)
        setAudioUrl(url)
        pushHistory(
          res.title || selectedFile.name,
          res.transcript,
          res.rewritten_text,
          url,
        )
        setStage('done')
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi chạy tự động.')
        setStage('idle')
      }
      return
    }

    if (!tiktokUrl.trim()) {
      setErrorMsg('Vui lòng dán link video TikTok trước.')
      return
    }

    setStage('downloading')
    try {
      const res = await runFullPipeline(
        tiktokUrl.trim(),
        prompt,
        geminiModel,
        voiceId,
        elevenModelId,
        voiceSettings,
        apiKeys,
      )
      setVideoMeta({
        title: res.title,
        author: res.author,
        duration: res.duration,
        sourceMethod: res.source_method,
      })
      setTranscript(res.transcript)
      setRewrittenText(res.rewritten_text)
      setScriptViewMode('preview')
      const url = base64ToBlobUrl(res.audio_base64, res.audio_mime_type)
      setAudioUrl(url)
      pushHistory(
        res.title || 'TikTok Voice Adam',
        res.transcript,
        res.rewritten_text,
        url,
      )
      setStage('done')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi chạy quy trình.')
      setStage('idle')
    }
  }

  const handleCopy = async (text: string, field: string) => {
    await navigator.clipboard.writeText(text)
    setCopiedField(field)
    setTimeout(() => setCopiedField(null), 1500)
  }

  const handleInsertEmotionTag = (tag: string) => {
    setScriptViewMode('edit')
    const el = scriptTextareaRef.current
    if (!el) {
      setRewrittenText((prev) => (prev ? `${prev}\n\n${tag} ` : `${tag} `))
      return
    }
    const start = el.selectionStart ?? rewrittenText.length
    const end = el.selectionEnd ?? rewrittenText.length
    const insertion = `${tag} `
    const next =
      rewrittenText.slice(0, start) + insertion + rewrittenText.slice(end)
    setRewrittenText(next)
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + insertion.length
      el.setSelectionRange(pos, pos)
    })
  }

  const stageLabel: Record<PipelineStage, string> = {
    idle: '',
    downloading: 'Đang tải TikTok & gửi Gemini gỡ băng + viết lại giọng Adam...',
    rewriting: 'Đang dùng Gemini viết lại kịch bản giọng Adam...',
    synthesizing: 'Đang tạo giọng đọc Adam Dominant bằng ElevenLabs...',
    done: 'Hoàn tất!',
  }

  const hasGeminiReady = Boolean(health?.has_gemini_key || geminiKey.trim())
  const hasElevenReady = Boolean(health?.has_elevenlabs_key || elevenLabsKey.trim())

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25">
              <Mic className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white sm:text-lg">
                VoiceAutomation
              </h1>
              <p className="text-xs text-slate-400">
                TikTok → Gemini STT & Adam Script → ElevenLabs Adam Dominant
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Backend Status Pill */}
            <button
              onClick={loadHealth}
              title={`Backend: ${API_BASE_URL}`}
              className="hidden items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-700 sm:flex"
            >
              {checkingHealth ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                  <span>Đang kết nối BE...</span>
                </>
              ) : health ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span>Backend sẵn sàng</span>
                </>
              ) : (
                <>
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  <span>BE chưa kết nối</span>
                </>
              )}
            </button>

            <button
              onClick={() => setShowSettings(true)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:bg-slate-800"
            >
              <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
              <span>API Keys & Cài đặt</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
        {/* Backend connection / key warning */}
        {healthError && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div className="flex-1">
              <p className="font-medium">
                Chưa kết nối được Backend ({API_BASE_URL})
              </p>
              <p className="mt-1 text-xs text-amber-200/80">
                Nếu bạn deploy lên Render gói Free, server có thể cần 30–50 giây để
                khởi động lại sau khi ngủ. Bấm thử lại sau vài giây.
              </p>
            </div>
            <button
              onClick={loadHealth}
              className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/30"
            >
              Thử lại
            </button>
          </div>
        )}

        {health && (!hasGeminiReady || !hasElevenReady) && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-sm text-indigo-200">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-4 w-4 shrink-0 text-indigo-400" />
              <span>
                Chưa cấu hình đầy đủ API Key ({!hasGeminiReady ? 'Gemini' : ''}
                {!hasGeminiReady && !hasElevenReady ? ' & ' : ''}
                {!hasElevenReady ? 'ElevenLabs' : ''}). Hãy thêm biến môi trường
                trên Render hoặc nhập trực tiếp tại đây.
              </span>
            </div>
            <button
              onClick={() => setShowSettings(true)}
              className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              Nhập Key
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <p className="flex-1 whitespace-pre-wrap">{errorMsg}</p>
            <button
              onClick={() => setErrorMsg(null)}
              className="text-rose-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* LEFT COLUMN: Input + Prompt + Scripts */}
          <div className="space-y-6 lg:col-span-8">
            {/* Step 1: Source Input Card */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-400">
                    1
                  </span>
                  <h2 className="text-sm font-semibold text-white">
                    Nguồn video / audio TikTok
                  </h2>
                </div>

                <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs">
                  <button
                    onClick={() => setInputTab('tiktok')}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                      inputTab === 'tiktok'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Dán link TikTok
                  </button>
                  <button
                    onClick={() => setInputTab('upload')}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                      inputTab === 'upload'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Tải file lên
                  </button>
                </div>
              </div>

              {inputTab === 'tiktok' ? (
                <div className="space-y-2">
                  <input
                    type="url"
                    value={tiktokUrl}
                    onChange={(e) => setTiktokUrl(e.target.value)}
                    placeholder="https://www.tiktok.com/@username/video/... hoặc https://vt.tiktok.com/..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <p className="text-xs text-slate-400">
                    Hệ thống tự tải video không watermark và tách audio sạch (không
                    cần dùng SnapTik thủ công).
                  </p>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/60 px-4 py-7 text-center transition hover:border-indigo-500/70 hover:bg-slate-950"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*,video/*"
                    className="hidden"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  />
                  <FileAudio className="mb-2 h-8 w-8 text-indigo-400" />
                  {selectedFile ? (
                    <>
                      <p className="text-sm font-medium text-white">
                        {selectedFile.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB — Bấm để
                        đổi file khác
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-medium text-slate-200">
                        Chọn file MP3, MP4, WAV, M4A... (tối đa 50MB)
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Dùng dự phòng khi link TikTok bị riêng tư hoặc bị chặn
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* Prompt Box */}
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">
                    Prompt xử lý Gemini (chỉ tiếng Việt)
                  </label>
                  <button
                    onClick={() => setPrompt(DEFAULT_PROMPT)}
                    className="text-xs text-indigo-400 hover:text-indigo-300"
                  >
                    Khôi phục mặc định
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              {/* Action Buttons */}
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <button
                  disabled={isBusy}
                  onClick={handleFullAuto}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>Chạy Full Auto (1-Click ra giọng Adam)</span>
                </button>

                <button
                  disabled={isBusy}
                  onClick={handleExtractAndRewrite}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-medium text-slate-100 transition hover:border-indigo-500 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Wand2 className="h-4 w-4 text-indigo-400" />
                  <span>Chỉ tách & viết kịch bản</span>
                </button>
              </div>

              {isBusy && (
                <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  <span>{stageLabel[stage]}</span>
                </div>
              )}
            </section>

            {/* Step 2 & 3: Transcript & Adam Script */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-400">
                    2
                  </span>
                  <h2 className="text-sm font-semibold text-white">
                    Gỡ băng gốc & Kịch bản giọng Adam Dominant
                  </h2>
                </div>

                {videoMeta?.title && (
                  <span className="max-w-xs truncate rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-300">
                    {videoMeta.author ? `${videoMeta.author} · ` : ''}
                    {videoMeta.title}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Original Transcript */}
                <div className="flex flex-col">
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-400">
                      Văn bản gốc (Speech-to-Text)
                    </label>
                    <button
                      disabled={!transcript}
                      onClick={() => handleCopy(transcript, 'transcript')}
                      className="flex items-center gap-1 text-xs text-slate-400 hover:text-white disabled:opacity-40"
                    >
                      {copiedField === 'transcript' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedField === 'transcript' ? 'Đã chép' : 'Chép'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={8}
                    value={transcript}
                    onChange={(e) => setTranscript(e.target.value)}
                    placeholder="Nội dung gốc trích từ video TikTok sẽ hiện ở đây..."
                    className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-300 placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {/* Rewritten Adam Dominant Text */}
                <div className="flex flex-col">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-indigo-300">
                      Kịch bản giọng Adam (kèm thẻ cảm xúc Eleven v3)
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="flex rounded-md border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setScriptViewMode('preview')}
                          className={`flex items-center gap-1 rounded px-2 py-0.5 transition ${
                            scriptViewMode === 'preview'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Eye className="h-3 w-3" />
                          Xem thẻ
                        </button>
                        <button
                          type="button"
                          onClick={() => setScriptViewMode('edit')}
                          className={`flex items-center gap-1 rounded px-2 py-0.5 transition ${
                            scriptViewMode === 'edit'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Pencil className="h-3 w-3" />
                          Sửa
                        </button>
                      </div>
                      <span className="text-xs text-slate-500">
                        {rewrittenText.length} ký tự
                      </span>
                      <button
                        disabled={!rewrittenText}
                        onClick={() => handleCopy(rewrittenText, 'rewritten')}
                        className="flex items-center gap-1 text-xs text-slate-400 hover:text-white disabled:opacity-40"
                      >
                        {copiedField === 'rewritten' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedField === 'rewritten' ? 'Đã chép' : 'Chép'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Emotion Tags Bar */}
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {QUICK_EMOTION_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleInsertEmotionTag(tag)}
                        title={`Chèn thẻ ${tag}`}
                        className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] text-indigo-300 transition hover:border-indigo-400 hover:bg-indigo-500/20 hover:text-white"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>

                  {scriptViewMode === 'preview' && rewrittenText ? (
                    <div
                      onClick={() => setScriptViewMode('edit')}
                      title="Bấm để chuyển sang chế độ chỉnh sửa"
                      className="min-h-[210px] flex-1 cursor-text space-y-3 overflow-y-auto rounded-xl border border-indigo-500/40 bg-slate-950 p-4 text-sm leading-relaxed text-slate-100"
                    >
                      {rewrittenText
                        .split(/\n+/)
                        .filter((line) => line.trim().length > 0)
                        .map((line, idx) => (
                          <p key={idx} className="leading-relaxed">
                            {line
                              .split(/(\[[a-zA-Z0-9_\s-]+\])/g)
                              .map((part, pIdx) =>
                                /^\[[a-zA-Z0-9_\s-]+\]$/.test(part) ? (
                                  <span
                                    key={pIdx}
                                    className="mr-1.5 inline-block rounded-md border border-indigo-400/30 bg-indigo-500/20 px-1.5 py-0.5 font-mono text-xs font-medium text-indigo-200"
                                  >
                                    {part}
                                  </span>
                                ) : (
                                  <span key={pIdx}>{part}</span>
                                ),
                              )}
                          </p>
                        ))}
                    </div>
                  ) : (
                    <textarea
                      ref={scriptTextareaRef}
                      rows={9}
                      value={rewrittenText}
                      onChange={(e) => setRewrittenText(e.target.value)}
                      placeholder="[questioning] Kịch bản giọng Adam Dominant kèm thẻ cảm xúc sẽ hiện ở đây..."
                      className="w-full flex-1 rounded-xl border border-indigo-500/40 bg-slate-950 p-3.5 text-sm leading-relaxed text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button
                  disabled={isBusy || !transcript.trim()}
                  onClick={handleRewriteAgain}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Viết lại kịch bản bằng Gemini
                </button>

                <button
                  disabled={isBusy || !rewrittenText.trim()}
                  onClick={handleGenerateVoice}
                  className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {stage === 'synthesizing' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                  <span>Tạo giọng Adam Dominant (ElevenLabs)</span>
                </button>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Audio Output + Voice Controls + History */}
          <div className="space-y-6 lg:col-span-4">
            {/* Step 3: Audio Player Output */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
              <div className="mb-4 flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-bold text-emerald-400">
                  3
                </span>
                <h2 className="text-sm font-semibold text-white">
                  File giọng đọc Adam Dominant
                </h2>
              </div>

              {audioUrl ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-500/30 bg-slate-950 p-3.5">
                    <audio controls src={audioUrl} className="w-full" />
                  </div>
                  <a
                    href={audioUrl}
                    download={`adam-dominant-${Date.now()}.mp3`}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-white"
                  >
                    <Download className="h-4 w-4" />
                    Tải file MP3 xuống
                  </a>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 p-6 text-center">
                  <Volume2 className="mx-auto mb-2 h-7 w-7 text-slate-600" />
                  <p className="text-xs text-slate-400">
                    Chưa có file âm thanh. Dán link TikTok và bấm{' '}
                    <span className="font-medium text-indigo-400">
                      Chạy Full Auto
                    </span>{' '}
                    hoặc{' '}
                    <span className="font-medium text-emerald-400">
                      Tạo giọng Adam
                    </span>
                    .
                  </p>
                </div>
              )}
            </section>

            {/* ElevenLabs Voice Settings */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Settings2 className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Cấu hình giọng ElevenLabs
                  </h2>
                </div>
                <button
                  onClick={handleLoadVoices}
                  disabled={loadingVoices}
                  className="text-xs text-indigo-400 hover:text-indigo-300 disabled:opacity-50"
                >
                  {loadingVoices ? 'Đang tải...' : 'Tải DS giọng'}
                </button>
              </div>

              <div className="space-y-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-slate-400">
                    Voice ID (Mặc định: Adam Dominant)
                  </label>
                  {voices.length > 0 ? (
                    <select
                      value={voiceId}
                      onChange={(e) => setVoiceId(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    >
                      {voices.map((v) => (
                        <option key={v.voice_id} value={v.voice_id}>
                          {v.name} ({v.voice_id.slice(0, 8)}...)
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={voiceId}
                      onChange={(e) => setVoiceId(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-slate-400">
                    Model ElevenLabs
                  </label>
                  <select
                    value={elevenModelId}
                    onChange={(e) => setElevenModelId(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="eleven_v3">
                      Eleven v3 (Khuyên dùng — Tiếng Việt & thẻ [emotion])
                    </option>
                    <option value="eleven_multilingual_v2">
                      Eleven Multilingual v2
                    </option>
                    <option value="eleven_flash_v2_5">
                      Eleven Flash v2.5 (Nhanh, tiết kiệm credit)
                    </option>
                    <option value="eleven_turbo_v2_5">
                      Eleven Turbo v2.5
                    </option>
                  </select>
                </div>

                {elevenModelId === 'eleven_v3' ? (
                  <>
                    <div>
                      <label className="mb-1.5 block text-slate-400">
                        Stability (Chế độ cảm xúc Eleven v3)
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { label: 'Creative', val: 0.0 },
                          { label: 'Natural', val: 0.5 },
                          { label: 'Robust', val: 1.0 },
                        ].map((opt) => {
                          const active =
                            (opt.val === 0.0 && voiceSettings.stability < 0.25) ||
                            (opt.val === 0.5 &&
                              voiceSettings.stability >= 0.25 &&
                              voiceSettings.stability < 0.75) ||
                            (opt.val === 1.0 && voiceSettings.stability >= 0.75)
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() =>
                                setVoiceSettings((s) => ({
                                  ...s,
                                  stability: opt.val,
                                }))
                              }
                              className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                                active
                                  ? 'border-indigo-500 bg-indigo-600 text-white'
                                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                              }`}
                            >
                              {opt.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <SliderField
                      label="Similarity Boost (Độ giống giọng gốc)"
                      value={voiceSettings.similarity_boost}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={(v) =>
                        setVoiceSettings((s) => ({ ...s, similarity_boost: v }))
                      }
                    />
                  </>
                ) : (
                  <>
                    <SliderField
                      label="Stability (Độ ổn định)"
                      value={voiceSettings.stability}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={(v) =>
                        setVoiceSettings((s) => ({ ...s, stability: v }))
                      }
                    />
                    <SliderField
                      label="Similarity Boost (Độ giống giọng gốc)"
                      value={voiceSettings.similarity_boost}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={(v) =>
                        setVoiceSettings((s) => ({ ...s, similarity_boost: v }))
                      }
                    />
                    <SliderField
                      label="Style Exaggeration (Nhấn nhá cảm xúc)"
                      value={voiceSettings.style}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={(v) =>
                        setVoiceSettings((s) => ({ ...s, style: v }))
                      }
                    />
                    <SliderField
                      label="Speed (Tốc độ đọc)"
                      value={voiceSettings.speed}
                      min={0.7}
                      max={1.2}
                      step={0.05}
                      onChange={(v) =>
                        setVoiceSettings((s) => ({ ...s, speed: v }))
                      }
                    />

                    <label className="flex items-center justify-between pt-1">
                      <span className="text-slate-300">Speaker Boost</span>
                      <input
                        type="checkbox"
                        checked={voiceSettings.use_speaker_boost}
                        onChange={(e) =>
                          setVoiceSettings((s) => ({
                            ...s,
                            use_speaker_boost: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 accent-indigo-500"
                      />
                    </label>
                  </>
                )}
              </div>
            </section>

            {/* Session History */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
              <div className="mb-3 flex items-center gap-2">
                <History className="h-4 w-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-white">
                  Lịch sử phiên ({history.length})
                </h2>
              </div>

              {history.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Các file audio bạn tạo trong phiên này sẽ được lưu nhanh ở đây.
                </p>
              ) : (
                <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/80 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <button
                          onClick={() => {
                            setTranscript(item.transcript)
                            setRewrittenText(item.rewrittenText)
                            setAudioUrl(item.audioUrl)
                          }}
                          className="truncate text-left text-xs font-medium text-slate-200 hover:text-indigo-400"
                        >
                          {item.title}
                        </button>
                        <span className="shrink-0 text-[11px] text-slate-500">
                          {item.createdAt}
                        </span>
                      </div>
                      <audio
                        controls
                        src={item.audioUrl}
                        className="h-8 w-full"
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {/* API Keys & Advanced Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                API Keys & Cài đặt nâng cao
              </h3>
              <button
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mb-4 text-xs leading-relaxed text-slate-400">
              Nếu bạn đã cấu hình{' '}
              <code className="text-indigo-300">GEMINI_API_KEY</code> và{' '}
              <code className="text-indigo-300">ELEVENLABS_API_KEY</code> trên
              Render, bạn có thể để trống các ô bên dưới. Key nhập ở đây chỉ lưu
              trên trình duyệt của bạn (localStorage).
            </p>

            <div className="space-y-4 text-xs">
              <div>
                <label className="mb-1 block font-medium text-slate-300">
                  Gemini API Key{' '}
                  {health?.has_gemini_key && (
                    <span className="text-emerald-400">(Đã có trên Server)</span>
                  )}
                </label>
                <input
                  type="password"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-300">
                  ElevenLabs API Key{' '}
                  {health?.has_elevenlabs_key && (
                    <span className="text-emerald-400">(Đã có trên Server)</span>
                  )}
                </label>
                <input
                  type="password"
                  value={elevenLabsKey}
                  onChange={(e) => setElevenLabsKey(e.target.value)}
                  placeholder="sk_..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-300">
                  Model Gemini
                </label>
                <select
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="gemini-2.5-flash">
                    gemini-2.5-flash (Khuyên dùng - Nhanh & Rẻ)
                  </option>
                  <option value="gemini-2.5-pro">
                    gemini-2.5-pro (Viết lại văn phong hay hơn)
                  </option>
                </select>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-[11px] text-slate-400">
                Backend URL hiện tại:{' '}
                <span className="font-mono text-slate-200">{API_BASE_URL}</span>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setShowSettings(false)}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Lưu & Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (val: number) => void
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-slate-400">
        <span>{label}</span>
        <span className="font-mono text-slate-200">{value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-indigo-500"
      />
    </div>
  )
}
