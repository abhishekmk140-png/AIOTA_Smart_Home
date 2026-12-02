import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Mic, MicOff, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react'
import { api } from './api'
import type { AssistantResponse } from './types'

type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  executed?: string[]
  suggestions?: string[]
}

type SpeechRecognitionInstance = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type GoogleAssistantProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentRoomId: number | null
  onCommandApplied: (res: AssistantResponse) => Promise<void> | void
}

const DEFAULT_SUGGESTIONS = [
  'Turn on Conference Room lights',
  'Switch off Hall AC',
  "What's the temperature?",
  'Which devices are on?',
]

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance
  }
  return w.SpeechRecognition || w.webkitSpeechRecognition || null
}

export function GoogleAssistant({
  open,
  onOpenChange,
  currentRoomId,
  onCommandApplied,
}: GoogleAssistantProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Hi! I'm your AIOTA Assistant. Tap the mic or say what you need—lights, fans, AC, scenes, or room status.",
      suggestions: DEFAULT_SUGGESTIONS,
    },
  ])
  const [inputText, setInputText] = useState('')
  const [interimText, setInterimText] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [voiceSpeak, setVoiceSpeak] = useState<boolean>(() => localStorage.getItem('aiota-voice-tts') !== 'false')
  const [wakeWordEnabled, setWakeWordEnabled] = useState<boolean>(() => localStorage.getItem('aiota-wake-word') === 'true')
  const [speechSupported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null)
  const [micError, setMicError] = useState('')

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, interimText, open])

  function speakReply(text: string) {
    if (!voiceSpeak || typeof window === 'undefined' || !('speechSynthesis' in window)) return
    try {
      window.speechSynthesis.cancel()
      const utter = new SpeechSynthesisUtterance(text)
      utter.rate = 1.04
      utter.pitch = 1.02
      utter.lang = 'en-US'
      window.speechSynthesis.speak(utter)
    } catch { }
  }

  async function submitCommand(raw: string) {
    const text = raw.trim()
    if (!text || isSending) return
    setInputText('')
    setInterimText('')
    setMicError('')

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text }
    setMessages((prev) => [...prev, userMsg])
    setIsSending(true)

    try {
      const res = await api.assistantCommand(text, currentRoomId)
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        executed: res.executed,
        suggestions: res.suggestions?.length ? res.suggestions : DEFAULT_SUGGESTIONS,
      }
      setMessages((prev) => [...prev, botMsg])
      speakReply(res.reply)
      await onCommandApplied(res)
    } catch {
      const errReply = "I couldn't reach the AIOTA backend right now. Please check your connection."
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: errReply, suggestions: DEFAULT_SUGGESTIONS },
      ])
      speakReply(errReply)
    } finally {
      setIsSending(false)
    }
  }

  function stopListening() {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop() } catch { }
      recognitionRef.current = null
    }
    setIsListening(false)
    setInterimText('')
  }

  function startListening() {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setMicError('Voice input requires Chrome, Edge, or Safari. You can still type commands below.')
      return
    }
    if (wakeRecRef.current) {
      try { wakeRecRef.current.abort() } catch { }
      wakeRecRef.current = null
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel() } catch { }
    }

    setMicError('')
    const rec = new Ctor()
    rec.lang = 'en-US'
    rec.continuous = false
    rec.interimResults = true

    rec.onresult = (event) => {
      let combined = ''
      let hasFinal = false
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i]
        combined += res[0]?.transcript || ''
        if (res.isFinal) hasFinal = true
      }
      const trimmed = combined.trim()
      setInterimText(trimmed)
      if (hasFinal && trimmed) {
        stopListening()
        void submitCommand(trimmed)
      }
    }

    rec.onerror = (event) => {
      setIsListening(false)
      setInterimText('')
      if (event.error === 'not-allowed') {
        setMicError('Microphone access was blocked. Allow microphone permission or type below.')
      } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
        setMicError(`Voice capture error: ${event.error}`)
      }
    }

    rec.onend = () => {
      setIsListening(false)
    }

    recognitionRef.current = rec
    try {
      rec.start()
      setIsListening(true)
    } catch {
      setIsListening(false)
      setMicError('Could not start microphone listener.')
    }
  }

  // Optional passive Wake-Word listener ("Hey Google" / "Hey AIOTA")
  useEffect(() => {
    if (!wakeWordEnabled || open || isListening) {
      if (wakeRecRef.current) {
        try { wakeRecRef.current.abort() } catch { }
        wakeRecRef.current = null
      }
      return
    }
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) return

    let cancelled = false
    const startWakeListener = () => {
      if (cancelled) return
      const rec = new Ctor()
      rec.lang = 'en-US'
      rec.continuous = true
      rec.interimResults = true
      rec.onresult = (event) => {
        for (let i = 0; i < event.results.length; i++) {
          const phrase = (event.results[i][0]?.transcript || '').toLowerCase()
          const wakeMatch = /\b(hey|ok|okay)\s+(google|aiota)\b(.*)$/i.exec(phrase)
          if (wakeMatch) {
            try { rec.abort() } catch { }
            wakeRecRef.current = null
            onOpenChange(true)
            const trailing = (wakeMatch[3] || '').trim()
            if (event.results[i].isFinal && trailing.length > 2) {
              void submitCommand(trailing)
            } else {
              window.setTimeout(() => startListening(), 220)
            }
            return
          }
        }
      }
      rec.onend = () => {
        if (!cancelled) {
          window.setTimeout(startWakeListener, 700)
        }
      }
      rec.onerror = () => {
        if (!cancelled) {
          window.setTimeout(startWakeListener, 1500)
        }
      }
      wakeRecRef.current = rec
      try { rec.start() } catch { }
    }

    startWakeListener()
    return () => {
      cancelled = true
      if (wakeRecRef.current) {
        try { wakeRecRef.current.abort() } catch { }
        wakeRecRef.current = null
      }
    }
  }, [wakeWordEnabled, open, isListening])

  function handleFabClick() {
    onOpenChange(true)
    if (speechSupported) {
      window.setTimeout(() => startListening(), 140)
    }
  }

  return (
    <>
      {/* Floating Google-Assistant Style 4-Color Voice FAB */}
      <button
        className={`gassist-fab ${isListening ? 'is-listening' : ''} ${wakeWordEnabled ? 'wake-active' : ''}`}
        onClick={handleFabClick}
        title={wakeWordEnabled ? 'AI Voice Assistant (Hey Google / Hey AIOTA active)' : 'Ask AI Voice Assistant'}
      >
        <span className="gassist-fab-ring" />
        <span className="gassist-fab-core">
          <Mic size={22} />
        </span>
      </button>

      {/* Google Assistant Sheet Overlay */}
      {open && (
        <div
          className="bottom-sheet-backdrop"
          onClick={() => {
            stopListening()
            onOpenChange(false)
          }}
        >
          <div className="bottom-sheet gassist-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />

            {/* Assistant Header */}
            <div className="gassist-header">
              <div className="gassist-brand">
                <div className="gassist-four-dots" aria-hidden="true">
                  <span className="gdot blue" />
                  <span className="gdot red" />
                  <span className="gdot yellow" />
                  <span className="gdot green" />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>AIOTA Assistant</h3>
                  <small style={{ color: 'var(--muted)', fontSize: 11 }}>
                    {isListening ? 'Listening... Speak a command' : isSending ? 'Thinking...' : 'Google Assistant-style Voice Control'}
                  </small>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  className={`icon-pill-btn ${voiceSpeak ? 'active' : ''}`}
                  title={voiceSpeak ? 'Voice replies ON (Tap to mute)' : 'Voice replies Muted'}
                  onClick={() => {
                    const next = !voiceSpeak
                    setVoiceSpeak(next)
                    localStorage.setItem('aiota-voice-tts', String(next))
                    if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                      window.speechSynthesis.cancel()
                    }
                  }}
                >
                  {voiceSpeak ? <Volume2 size={15} color="var(--accent-light)" /> : <VolumeX size={15} />}
                </button>
                {speechSupported && (
                  <button
                    className={`gassist-wake-pill ${wakeWordEnabled ? 'active' : ''}`}
                    title="Enable hands-free 'Hey Google / Hey AIOTA' wake word"
                    onClick={() => {
                      const next = !wakeWordEnabled
                      setWakeWordEnabled(next)
                      localStorage.setItem('aiota-wake-word', String(next))
                    }}
                  >
                    <Sparkles size={11} />
                    {wakeWordEnabled ? 'Wake ON' : 'Wake OFF'}
                  </button>
                )}
                <button
                  className="icon-pill-btn"
                  onClick={() => {
                    stopListening()
                    onOpenChange(false)
                  }}
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* Google 4-Color Listening Equalizer */}
            <div className={`gassist-wave-bar ${isListening ? 'active' : ''}`}>
              <span className="gwave w1" />
              <span className="gwave w2" />
              <span className="gwave w3" />
              <span className="gwave w4" />
              <span className="gwave w5" />
            </div>

            {micError && (
              <div className="mobile-alert info" style={{ margin: '6px 0 8px' }}>
                <span>{micError}</span>
              </div>
            )}

            {/* Chat Transcript */}
            <div className="gassist-chat-list">
              {messages.map((m) => (
                <div key={m.id} className={`gassist-msg-row ${m.role}`}>
                  <div className={`gassist-bubble ${m.role}`}>
                    <p style={{ margin: 0 }}>{m.text}</p>
                    {m.executed && m.executed.length > 0 && (
                      <div className="gassist-executed-list">
                        {m.executed.map((item, idx) => (
                          <span key={idx} className="gassist-executed-chip">
                            <CheckCircle2 size={11} /> {item}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {m.suggestions && m.role === 'assistant' && m.id === messages[messages.length - 1]?.id && (
                    <div className="gassist-suggestions">
                      {m.suggestions.map((s) => (
                        <button
                          key={s}
                          className="gassist-suggestion-chip"
                          onClick={() => void submitCommand(s)}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {interimText && (
                <div className="gassist-msg-row user">
                  <div className="gassist-bubble user interim">
                    <p style={{ margin: 0 }}>{interimText}...</p>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Controls: Google Mic + Text Fallback */}
            <div className="gassist-composer">
              <button
                className={`gassist-mic-btn ${isListening ? 'listening' : ''}`}
                onClick={() => (isListening ? stopListening() : startListening())}
                title={isListening ? 'Stop listening' : 'Tap to speak'}
              >
                {isListening ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
              <input
                className="sheet-input"
                style={{ marginBottom: 0, flex: 1 }}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitCommand(inputText)
                }}
                placeholder='Ask anything or say "Turn on Conference lights"...'
              />
              <button
                className="btn-primary"
                style={{ padding: '10px 14px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                disabled={!inputText.trim() || isSending}
                onClick={() => void submitCommand(inputText)}
              >
                <Send size={15} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
