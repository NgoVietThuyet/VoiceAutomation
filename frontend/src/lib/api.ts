export interface VoiceSettings {
  stability: number
  similarity_boost: number
  style: number
  use_speaker_boost: boolean
  speed: number
}

export interface HealthInfo {
  status: string
  has_gemini_key: boolean
  has_elevenlabs_key: boolean
  default_voice_id: string
  default_model_id: string
  default_gemini_model: string
  default_prompt: string
}

export interface TranscribeResult {
  title?: string | null
  author?: string | null
  duration?: number | null
  source_method: string
  transcript: string
  rewritten_text: string
}

export interface FullPipelineResult extends TranscribeResult {
  audio_base64: string
  audio_mime_type: string
}

export interface VoiceItem {
  voice_id: string
  name: string
  category?: string | null
  description?: string | null
  preview_url?: string | null
}

export interface ApiKeysOverride {
  geminiKey?: string
  elevenLabsKey?: string
}

export const DEFAULT_PROMPT =
  'Chuyển file audio này thành text, dùng text đó viết lại cho chuẩn giọng của adam dominant xưng hô vợ chồng'

export const DEFAULT_ADAM_VOICE_ID = 'pNInz6obpgDQGcFmaJgB'

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD
    ? 'https://voiceautomation.onrender.com'
    : 'http://localhost:8000')
).replace(/\/+$/, '')

function buildHeaders(
  keys?: ApiKeysOverride,
  contentType?: string,
): Record<string, string> {
  const headers: Record<string, string> = {}
  if (contentType) {
    headers['Content-Type'] = contentType
  }
  if (keys?.geminiKey?.trim()) {
    headers['X-Gemini-Api-Key'] = keys.geminiKey.trim()
  }
  if (keys?.elevenLabsKey?.trim()) {
    headers['X-ElevenLabs-Api-Key'] = keys.elevenLabsKey.trim()
  }
  return headers
}

async function parseError(resp: Response): Promise<string> {
  try {
    const data = await resp.json()
    if (typeof data?.detail === 'string') return data.detail
    if (data?.detail) return JSON.stringify(data.detail)
  } catch {
    // ignore JSON parse failure
  }
  return `Lỗi máy chủ (${resp.status})`
}

export async function checkHealth(): Promise<HealthInfo> {
  const resp = await fetch(`${API_BASE_URL}/api/health`)
  if (!resp.ok) throw new Error(await parseError(resp))
  return resp.json()
}

interface BrowserResolvedTikTok {
  direct_media_url?: string
  media_title?: string
  media_author?: string
  media_duration?: number
}

async function resolveTikTokViaBrowser(
  tiktokUrl: string,
): Promise<BrowserResolvedTikTok> {
  try {
    const resp = await fetch(
      `https://www.tikwm.com/api/?url=${encodeURIComponent(tiktokUrl)}&hd=0`,
    )
    if (!resp.ok) return {}
    const payload = await resp.json()
    if (payload?.code !== 0 || !payload?.data) return {}

    const info = payload.data
    let mediaUrl: string | undefined = info.play || info.wmplay
    if (!mediaUrl && Array.isArray(info.images) && info.images.length > 0) {
      mediaUrl = info.music
    }
    if (!mediaUrl) return {}
    if (mediaUrl.startsWith('/')) {
      mediaUrl = `https://www.tikwm.com${mediaUrl}`
    }

    return {
      direct_media_url: mediaUrl,
      media_title: info.title || undefined,
      media_author:
        info.author?.nickname || info.author?.unique_id || undefined,
      media_duration:
        typeof info.duration === 'number' ? info.duration : undefined,
    }
  } catch {
    return {}
  }
}

export async function transcribeFromUrl(
  tiktokUrl: string,
  prompt: string,
  geminiModel: string,
  keys?: ApiKeysOverride,
): Promise<TranscribeResult> {
  const resolved = await resolveTikTokViaBrowser(tiktokUrl)
  const resp = await fetch(`${API_BASE_URL}/api/transcribe-url`, {
    method: 'POST',
    headers: buildHeaders(keys, 'application/json'),
    body: JSON.stringify({
      tiktok_url: tiktokUrl,
      prompt,
      gemini_model: geminiModel || undefined,
      ...resolved,
    }),
  })
  if (!resp.ok) throw new Error(await parseError(resp))
  return resp.json()
}

export async function transcribeFromFile(
  file: File,
  prompt: string,
  geminiModel: string,
  keys?: ApiKeysOverride,
): Promise<TranscribeResult> {
  const form = new FormData()
  form.append('file', file)
  form.append('prompt', prompt)
  if (geminiModel) {
    form.append('gemini_model', geminiModel)
  }

  const resp = await fetch(`${API_BASE_URL}/api/transcribe-file`, {
    method: 'POST',
    headers: buildHeaders(keys),
    body: form,
  })
  if (!resp.ok) throw new Error(await parseError(resp))
  return resp.json()
}

export async function rewriteTranscript(
  transcript: string,
  prompt: string,
  geminiModel: string,
  keys?: ApiKeysOverride,
): Promise<TranscribeResult> {
  const resp = await fetch(`${API_BASE_URL}/api/rewrite`, {
    method: 'POST',
    headers: buildHeaders(keys, 'application/json'),
    body: JSON.stringify({
      transcript,
      prompt,
      gemini_model: geminiModel || undefined,
    }),
  })
  if (!resp.ok) throw new Error(await parseError(resp))
  return resp.json()
}

export async function generateSpeech(
  text: string,
  voiceId: string,
  modelId: string,
  voiceSettings: VoiceSettings,
  keys?: ApiKeysOverride,
): Promise<Blob> {
  const resp = await fetch(`${API_BASE_URL}/api/tts`, {
    method: 'POST',
    headers: buildHeaders(keys, 'application/json'),
    body: JSON.stringify({
      text,
      voice_id: voiceId,
      model_id: modelId,
      voice_settings: voiceSettings,
    }),
  })
  if (!resp.ok) throw new Error(await parseError(resp))
  return resp.blob()
}

export async function runFullPipeline(
  tiktokUrl: string,
  prompt: string,
  geminiModel: string,
  voiceId: string,
  modelId: string,
  voiceSettings: VoiceSettings,
  keys?: ApiKeysOverride,
): Promise<FullPipelineResult> {
  const resolved = await resolveTikTokViaBrowser(tiktokUrl)
  const resp = await fetch(`${API_BASE_URL}/api/pipeline`, {
    method: 'POST',
    headers: buildHeaders(keys, 'application/json'),
    body: JSON.stringify({
      tiktok_url: tiktokUrl,
      prompt,
      gemini_model: geminiModel || undefined,
      voice_id: voiceId,
      model_id: modelId,
      voice_settings: voiceSettings,
      ...resolved,
    }),
  })
  if (!resp.ok) throw new Error(await parseError(resp))
  return resp.json()
}

export async function fetchVoices(keys?: ApiKeysOverride): Promise<VoiceItem[]> {
  const resp = await fetch(`${API_BASE_URL}/api/voices`, {
    headers: buildHeaders(keys),
  })
  if (!resp.ok) throw new Error(await parseError(resp))
  return resp.json()
}

export function base64ToBlobUrl(base64: string, mimeType = 'audio/mpeg'): string {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  const blob = new Blob([bytes], { type: mimeType })
  return URL.createObjectURL(blob)
}
