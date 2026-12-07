import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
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
  onresult: ((event: { resultIndex?: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

export type GoogleAssistantHandle = {
  openAndListen: () => void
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

function playAssistantChime(kind: 'start' | 'done') {
  try {
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
    const AudioCtx = w.AudioContext || w.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    if (kind === 'start') {
      // Alexa-style ascending cyan activation chime
      osc.frequency.setValueAtTime(587, now)
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.11)
    } else {
      // Subtle completion chime
      osc.frequency.setValueAtTime(880, now)
      osc.frequency.exponentialRampToValueAtTime(659, now + 0.09)
    }
    gain.gain.setValueAtTime(0.06, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.14)
  } catch { }
}

export const GoogleAssistant = forwardRef<GoogleAssistantHandle, GoogleAssistantProps>(function GoogleAssistant(
  { open, onOpenChange, currentRoomId, onCommandApplied },
  ref
) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hi, I\'m Jarvis. Say "Jarvis" anytime—or tap the mic—to control lights, fans, AC, scenes, or ask me anything.',
      suggestions: DEFAULT_SUGGESTIONS,
    },
  ])
  const [inputText, setInputText] = useState('')
  const [interimText, setInterimText] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [voiceSpeak, setVoiceSpeak] = useState<boolean>(() => localStorage.getItem('aiota-voice-tts') !== 'false')
  const [wakeWordEnabled, setWakeWordEnabled] = useState<boolean>(() => localStorage.getItem('aiota-wake-word') !== 'false')
  const [speechSupported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null)
  const [micError, setMicError] = useState('')

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const chatListRef = useRef<HTMLDivElement | null>(null)
  const manualListeningRef = useRef(false)
  const isSpeakingRef = useRef(false)
  const restartTimerRef = useRef<number | null>(null)
  const openRef = useRef(open)
  openRef.current = open

  // Scroll ONLY inside the chat container (never shift outer viewport/sheet)
  useEffect(() => {
    const el = chatListRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages, interimText, open])

  function clearRestartTimer() {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
  }

  function speakReply(text: string, resumeAfterSpeak = false) {
    if (!voiceSpeak || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (resumeAfterSpeak && manualListeningRef.current && openRef.current) {
        startListening(true)
      }
      return
    }
    try {
      isSpeakingRef.current = true
      window.speechSynthesis.cancel()
      const utter = new SpeechSynthesisUtterance(text)
      const voices = window.speechSynthesis.getVoices?.() || []
      const preferredVoice = voices.find((v) =>
        /en/i.test(v.lang) && /(aria|jenny|samantha|google us english|natural)/i.test(v.name)
      )
      if (preferredVoice) utter.voice = preferredVoice
      utter.rate = 1.03
      utter.pitch = 1.0
      utter.lang = 'en-US'
      let finished = false
      const doneSpeaking = () => {
        if (finished) return
        finished = true
        isSpeakingRef.current = false
        if (resumeAfterSpeak && manualListeningRef.current && openRef.current) {
          restartTimerRef.current = window.setTimeout(() => startListening(true), 200)
        }
      }
      utter.onend = doneSpeaking
      utter.onerror = doneSpeaking
      window.speechSynthesis.speak(utter)
      window.setTimeout(doneSpeaking, Math.min(8000, Math.max(2200, text.length * 80)))
    } catch {
      isSpeakingRef.current = false
    }
  }

  async function submitCommand(raw: string, fromVoice = false) {
    const text = raw.trim()
    if (!text || isSending) return
    setInputText('')
    setInterimText('')
    setMicError('')

    // Alexa-style immediate stop/cancel handling
    if (/^(?:jarvis|alexa)?[,:\s]*(stop|cancel|never\s*mind|be quiet|quiet)[!.\s]*$/i.test(text)) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        isSpeakingRef.current = false
        try { window.speechSynthesis.cancel() } catch { }
      }
      stopListening(true)
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', text },
        { id: `a-${Date.now() + 1}`, role: 'assistant', text: 'Okay.', suggestions: DEFAULT_SUGGESTIONS },
      ])
      return
    }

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
      playAssistantChime('done')
      speakReply(res.reply, fromVoice)
      await onCommandApplied(res)
    } catch {
      const errReply = "I couldn't reach the Jarvis backend right now. Please check your connection."
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: errReply, suggestions: DEFAULT_SUGGESTIONS },
      ])
      speakReply(errReply, false)
    } finally {
      setIsSending(false)
    }
  }

  function stopListening(disableKeepAlive = true) {
    if (disableKeepAlive) {
      manualListeningRef.current = false
      clearRestartTimer()
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current
      recognitionRef.current = null
      rec.onresult = null
      rec.onerror = null
      rec.onend = null
      try { rec.abort() } catch { }
    }
    setIsListening(false)
    setInterimText('')
  }

  function startListening(isResume = false) {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setMicError('Voice input requires Chrome, Edge, or Safari. You can type commands below.')
      return
    }

    clearRestartTimer()
    manualListeningRef.current = true

    // Cleanly tear down passive wake-word recognition before taking mic focus
    let hadWakeActive = false
    if (wakeRecRef.current) {
      hadWakeActive = true
      const wrec = wakeRecRef.current
      wakeRecRef.current = null
      wrec.onresult = null
      wrec.onerror = null
      wrec.onend = null
      try { wrec.abort() } catch { }
    }

    if (recognitionRef.current) {
      const prev = recognitionRef.current
      recognitionRef.current = null
      prev.onresult = null
      prev.onerror = null
      prev.onend = null
      try { prev.abort() } catch { }
    }

    if (!isResume && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      isSpeakingRef.current = false
      try { window.speechSynthesis.cancel() } catch { }
    }

    setMicError('')

    const launch = () => {
      if (!manualListeningRef.current) return
      const rec = new Ctor()
      rec.lang = 'en-US'
      rec.continuous = true
      rec.interimResults = true

      rec.onresult = (event) => {
        let interim = ''
        let finalText = ''
        const startIdx = event.resultIndex ?? 0
        for (let i = startIdx; i < event.results.length; i++) {
          const res = event.results[i]
          const transcript = res[0]?.transcript || ''
          if (res.isFinal) {
            finalText += transcript + ' '
          } else {
            interim += transcript
          }
        }
        if (interim.trim()) {
          setInterimText(interim.trim())
        }
        const cleanFinal = finalText.trim()
        if (cleanFinal) {
          setInterimText('')
          // Pause mic briefly during TTS playback so assistant doesn't hear itself
          if (voiceSpeak && 'speechSynthesis' in window) {
            stopListening(false)
          }
          void submitCommand(cleanFinal, true)
        }
      }

      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          manualListeningRef.current = false
          setIsListening(false)
          setMicError('Microphone permission blocked. Allow mic access in your browser or type below.')
          return
        }
        if (event.error === 'audio-capture') {
          manualListeningRef.current = false
          setIsListening(false)
          setMicError('No microphone detected on this device. You can type commands below.')
          return
        }
        // Keep listening calmly through transient 'no-speech' / 'network' pauses
        if (event.error === 'no-speech' && manualListeningRef.current && openRef.current) {
          setInterimText('')
          return
        }
        if (event.error !== 'aborted') {
          setMicError(`Voice notice: ${event.error}`)
        }
      }

      rec.onend = () => {
        recognitionRef.current = null
        // Keep assistant listening continuously while sheet is open & mic wasn't stopped
        if (manualListeningRef.current && openRef.current && !isSpeakingRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            if (manualListeningRef.current && openRef.current && !isSpeakingRef.current) {
              startListening(true)
            }
          }, 220)
        } else {
          setIsListening(false)
          setInterimText('')
        }
      }

      recognitionRef.current = rec
      try {
        rec.start()
        setIsListening(true)
        if (!isResume) {
          playAssistantChime('start')
        }
      } catch {
        setIsListening(false)
        manualListeningRef.current = false
        setMicError('Could not start microphone listener. Tap the mic button to retry.')
      }
    }

    if (hadWakeActive) {
      restartTimerRef.current = window.setTimeout(launch, 120)
    } else {
      launch()
    }
  }

  function handleOpenAndListen() {
    onOpenChange(true)
    if (speechSupported) {
      startListening(false)
    }
  }

  useImperativeHandle(ref, () => ({
    openAndListen: handleOpenAndListen,
  }))

  // Clean up mic cleanly if sheet is closed externally
  useEffect(() => {
    if (!open && (isListening || manualListeningRef.current)) {
      stopListening(true)
    }
  }, [open])

  // Hands-free Alexa-style Wake-Word listener ("Jarvis" / "Hey Jarvis") when sheet is closed
  useEffect(() => {
    if (!wakeWordEnabled || open || isListening) {
      if (wakeRecRef.current) {
        const wrec = wakeRecRef.current
        wakeRecRef.current = null
        wrec.onresult = null
        wrec.onerror = null
        wrec.onend = null
        try { wrec.abort() } catch { }
      }
      return
    }
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) return

    let cancelled = false
    const startWakeListener = () => {
      if (cancelled || openRef.current) return
      const rec = new Ctor()
      rec.lang = 'en-US'
      rec.continuous = true
      rec.interimResults = true
      rec.onresult = (event) => {
        const startIdx = event.resultIndex ?? 0
        for (let i = startIdx; i < event.results.length; i++) {
          const phrase = (event.results[i][0]?.transcript || '').toLowerCase()
          const wakeMatch = /\b(?:(?:hey|ok|okay|hi|hello)\s+)?(jarvis|alexa|aiota)\b[,:\s]*(.*)$/i.exec(phrase)
          if (wakeMatch) {
            const trailing = (wakeMatch[2] || '').trim()
            if (!event.results[i].isFinal && trailing.length > 0) {
              // Wait briefly for the user to finish speaking their command after "Jarvis..."
              return
            }
            rec.onend = null
            rec.onerror = null
            rec.onresult = null
            try { rec.abort() } catch { }
            wakeRecRef.current = null
            onOpenChange(true)
            playAssistantChime('start')
            if (event.results[i].isFinal && trailing.length > 2) {
              manualListeningRef.current = true
              void submitCommand(trailing, true)
            } else {
              window.setTimeout(() => startListening(false), 160)
            }
            return
          }
        }
      }
      rec.onend = () => {
        if (!cancelled && !openRef.current) {
          window.setTimeout(startWakeListener, 700)
        }
      }
      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          cancelled = true
          return
        }
        if (!cancelled && !openRef.current) {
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
        const wrec = wakeRecRef.current
        wakeRecRef.current = null
        wrec.onresult = null
        wrec.onerror = null
        wrec.onend = null
        try { wrec.abort() } catch { }
      }
    }
  }, [wakeWordEnabled, open, isListening])

  return (
    <>
      {/* Floating Alexa-Style Cyan Voice FAB for Jarvis */}
      <button
        className={`gassist-fab ${isListening ? 'is-listening' : ''} ${wakeWordEnabled ? 'wake-active' : ''}`}
        onClick={handleOpenAndListen}
        title={wakeWordEnabled ? 'Jarvis Voice Assistant (Say "Jarvis" anytime)' : 'Ask Jarvis'}
      >
        <span className="gassist-fab-ring" />
        <span className="gassist-fab-core">
          <Mic size={22} />
        </span>
      </button>

      {/* Jarvis Assistant Sheet Overlay */}
      {open && (
        <div
          className="bottom-sheet-backdrop"
          onClick={() => {
            stopListening(true)
            onOpenChange(false)
          }}
        >
          <div className="bottom-sheet gassist-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />

            {/* Assistant Header */}
            <div className="gassist-header">
              <div className="gassist-brand">
                <div className={`jarvis-orb ${isListening ? 'listening' : ''}`} aria-hidden="true" />
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>Jarvis</h3>
                  <small style={{ color: 'var(--muted)', fontSize: 11 }}>
                    {isListening
                      ? 'Listening... Say a command'
                      : isSending
                        ? 'Jarvis is thinking...'
                        : 'Say "Jarvis" or tap mic to speak'}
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
                      isSpeakingRef.current = false
                      window.speechSynthesis.cancel()
                    }
                  }}
                >
                  {voiceSpeak ? <Volume2 size={15} color="var(--accent-light)" /> : <VolumeX size={15} />}
                </button>
                {speechSupported && (
                  <button
                    className={`gassist-wake-pill ${wakeWordEnabled ? 'active' : ''}`}
                    title='Enable hands-free "Jarvis" wake word'
                    onClick={() => {
                      const next = !wakeWordEnabled
                      setWakeWordEnabled(next)
                      localStorage.setItem('aiota-wake-word', String(next))
                    }}
                  >
                    <Sparkles size={11} />
                    {wakeWordEnabled ? 'Jarvis ON' : 'Jarvis OFF'}
                  </button>
                )}
                <button
                  className="icon-pill-btn"
                  onClick={() => {
                    stopListening(true)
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
              <div className="mobile-alert info" style={{ margin: '0 0 8px' }}>
                <span>{micError}</span>
              </div>
            )}

            {/* Chat Transcript */}
            <div className="gassist-chat-list" ref={chatListRef}>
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
                          onClick={() => void submitCommand(s, false)}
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
            </div>

            {/* Bottom Controls: Google Mic + Text Fallback */}
            <div className="gassist-composer">
              <button
                className={`gassist-mic-btn ${isListening ? 'listening' : ''}`}
                onClick={() => (isListening ? stopListening(true) : startListening(false))}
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
                  if (e.key === 'Enter') void submitCommand(inputText, false)
                }}
                placeholder='Ask Jarvis anything or say "Jarvis, turn on lights"...'
              />
              <button
                className="btn-primary"
                style={{ padding: '10px 14px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                disabled={!inputText.trim() || isSending}
                onClick={() => void submitCommand(inputText, false)}
              >
                <Send size={15} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
})
