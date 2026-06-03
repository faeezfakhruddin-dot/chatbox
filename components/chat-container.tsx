'use client'

import { useEffect, useState, useRef } from 'react'
import { createClient } from '@/lib/supabase'
import { Message, Profile, Room } from '@/lib/types'
import { 
  Paperclip, 
  Camera, 
  Mic, 
  Send, 
  Video, 
  VideoOff, 
  Volume2, 
  VolumeX, 
  Trash2, 
  Tv, 
  X,
  Play,
  Square,
  Hash
} from 'lucide-react'

/* Import LiveKit components */
import {
  LiveKitRoom,
  VideoConference,
  RoomAudioRenderer,
  ControlBar
} from '@livekit/components-react'
import '@livekit/components-styles'

interface ChatContainerProps {
  room: Room
  currentUser: Profile
  displayTitle: string
}

export default function ChatContainer({ room, currentUser, displayTitle }: ChatContainerProps) {
  const supabase = createClient()
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const [messages, setMessages] = useState<Message[]>([])
  const [inputText, setInputText] = useState('')
  const [loading, setLoading] = useState(false)

  /* Media Capture State */
  const [isRecording, setIsRecording] = useState(false)
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null)
  const [audioChunks, setAudioChunks] = useState<Blob[]>([])
  const [audioDuration, setAudioDuration] = useState(0)
  const durationInterval = useRef<any>(null)

  const [isCameraOpen, setIsCameraOpen] = useState(false)
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)
  const cameraVideoRef = useRef<HTMLVideoElement>(null)

  /* LiveKit WebRTC state */
  const [isLive, setIsLive] = useState(false) /* Whether *this* user is broadcasting */
  const [isWatching, setIsWatching] = useState(false) /* Whether *this* user is watching */
  const [livekitToken, setLivekitToken] = useState<string | null>(null)
  const [streamHost, setStreamHost] = useState<string | null>(null)
  const [streamActive, setStreamActive] = useState(false) /* Whether *any* stream is active in this room */
  
  const streamTimeoutRef = useRef<any>(null)
  const streamPulseIntervalRef = useRef<any>(null)

  /* Helper to fetch signed URLs for secure private storage files */
  const getSignedUrl = async (path: string): Promise<string> => {
    try {
      const { data, error } = await supabase.storage
        .from('chat-media')
        .createSignedUrl(path, 86400) /* 24 hours */
      return data?.signedUrl || ''
    } catch {
      return ''
    }
  }

  /* Load message history */
  const fetchMessages = async () => {
    const { data, error } = await supabase
      .from('messages')
      .select('*, profiles(*)')
      .eq('room_id', room.id)
      .order('created_at', { ascending: true })

    if (data) {
      /* Resolve paths to signed URLs dynamically */
      const resolved = await Promise.all(data.map(async (msg: any) => {
        if (msg.file_url) {
          const signedUrl = await getSignedUrl(msg.file_url)
          return { ...msg, file_url: signedUrl }
        }
        return msg
      }))
      setMessages(resolved)
      scrollToBottom()
    }
  }

  const scrollToBottom = () => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, 100)
  }

  useEffect(() => {
    fetchMessages()

    /* 1. Subscribe to new messages */
    const msgChannel = supabase.channel(`room-messages-${room.id}`)
      .on('postgres_changes', { 
        event: 'INSERT', 
        schema: 'public', 
        table: 'messages', 
        filter: `room_id=eq.${room.id}` 
      }, async (payload) => {
        const { data: profile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', payload.new.user_id)
          .single()

        let file_url = payload.new.file_url
        if (file_url) {
          file_url = await getSignedUrl(file_url)
        }

        const fullMsg = {
          ...payload.new,
          profiles: profile,
          file_url
        } as any

        setMessages((prev) => [...prev, fullMsg])
        scrollToBottom()
      })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'messages'
      }, (payload) => {
        setMessages((prev) => prev.filter(m => m.id !== payload.old.id))
      })
      .subscribe()

    /* 2. Set up Supabase Broadcast for Live Stream synchronization */
    const streamSyncChannel = supabase.channel(`room-stream-${room.id}`)
      .on('broadcast', { event: 'stream_status' }, (payload: any) => {
        const { active, host } = payload.payload
        setStreamActive(active)
        setStreamHost(host)

        /* Reset inactivity stream timeout */
        if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current)
        streamTimeoutRef.current = setTimeout(() => {
          setStreamActive(false)
          setStreamHost(null)
          setIsWatching(false)
        }, 12000) /* 12 seconds buffer */
      })
      .subscribe()

    return () => {
      supabase.removeChannel(msgChannel)
      supabase.removeChannel(streamSyncChannel)
      if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current)
      if (streamPulseIntervalRef.current) clearInterval(streamPulseIntervalRef.current)
      stopCamera()
    }
  }, [room.id])

  /* Send Text Message */
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!inputText.trim()) return

    const textToSend = inputText.trim()
    setInputText('')

    const { error } = await supabase.from('messages').insert({
      room_id: room.id,
      user_id: currentUser.id,
      content: textToSend,
      file_type: 'text'
    })

    if (error) console.error('Failed to send text message', error)
  }

  /* Upload Generic File */
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setLoading(true)
    let type: 'image' | 'video' | 'voice' | 'text' = 'image'
    if (file.type.startsWith('video/')) {
      type = 'video'
    } else if (file.type.startsWith('audio/')) {
      type = 'voice'
    }

    const fileExt = file.name.split('.').pop()
    const filePath = `rooms/${room.id}/${crypto.randomUUID()}.${fileExt}`

    const { data, error } = await supabase.storage
      .from('chat-media')
      .upload(filePath, file)

    if (error) {
      alert(`Upload failed: ${error.message}`)
      setLoading(false)
      return
    }

    await supabase.from('messages').insert({
      room_id: room.id,
      user_id: currentUser.id,
      file_url: filePath,
      file_type: type
    })

    setLoading(false)
  }

  /* Delete message */
  const handleDeleteMessage = async (msgId: string) => {
    const { error } = await supabase.from('messages').delete().eq('id', msgId)
    if (error) alert('Could not delete message: ' + error.message)
  }

  /* Audio recording helpers */
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      const chunks: Blob[] = []

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data)
      }

      recorder.onstop = async () => {
        const audioBlob = new Blob(chunks, { type: 'audio/webm' })
        const file = new File([audioBlob], `voice-${Date.now()}.webm`, { type: 'audio/webm' })
        
        setLoading(true)
        const filePath = `rooms/${room.id}/${crypto.randomUUID()}.webm`
        
        const { error: uploadErr } = await supabase.storage
          .from('chat-media')
          .upload(filePath, file)

        if (!uploadErr) {
          await supabase.from('messages').insert({
            room_id: room.id,
            user_id: currentUser.id,
            file_url: filePath,
            file_type: 'voice'
          })
        } else {
          console.error(uploadErr)
        }
        setLoading(false)
      }

      setAudioChunks(chunks)
      setMediaRecorder(recorder)
      recorder.start()
      setIsRecording(true)
      setAudioDuration(0)

      durationInterval.current = setInterval(() => {
        setAudioDuration((prev) => prev + 1)
      }, 1000)
    } catch (err) {
      alert('Could not access microphone.')
    }
  }

  const stopRecording = () => {
    if (mediaRecorder && isRecording) {
      mediaRecorder.stop()
      setIsRecording(false)
      clearInterval(durationInterval.current)
      mediaRecorder.stream.getTracks().forEach((track) => track.stop())
    }
  }

  /* Camera capture helpers */
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      setCameraStream(stream)
      setIsCameraOpen(true)
      setTimeout(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream
        }
      }, 100)
    } catch (err) {
      alert('Could not access camera.')
    }
  }

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop())
      setCameraStream(null)
    }
    setIsCameraOpen(false)
  }

  const captureSelfie = async () => {
    if (!cameraVideoRef.current) return

    const video = cameraVideoRef.current
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 640
    canvas.height = video.videoHeight || 480

    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(async (blob) => {
        if (!blob) return
        const file = new File([blob], `selfie-${Date.now()}.png`, { type: 'image/png' })
        
        setLoading(true)
        const filePath = `rooms/${room.id}/${crypto.randomUUID()}.png`
        
        const { error: uploadErr } = await supabase.storage
          .from('chat-media')
          .upload(filePath, file)

        if (!uploadErr) {
          await supabase.from('messages').insert({
            room_id: room.id,
            user_id: currentUser.id,
            file_url: filePath,
            file_type: 'image'
          })
        }
        stopCamera()
        setLoading(false)
      }, 'image/png')
    }
  }

  /* LiveKit action controls */
  const handleGoLive = async () => {
    if (isLive) {
      if (streamPulseIntervalRef.current) clearInterval(streamPulseIntervalRef.current)
      setIsLive(false)
      setStreamActive(false)
      setLivekitToken(null)
      return
    }

    try {
      setLoading(true)
      const res = await fetch(
        `/api/livekit?room=${room.id}&username=${encodeURIComponent(currentUser.username)}&identity=${currentUser.id}`
      )
      const data = await res.json()
      
      if (data.token) {
        setLivekitToken(data.token)
        setIsLive(true)
        setStreamActive(true)
        setStreamHost(currentUser.username)

        const syncChan = supabase.channel(`room-stream-${room.id}`)
        streamPulseIntervalRef.current = setInterval(() => {
          syncChan.send({
            type: 'broadcast',
            event: 'stream_status',
            payload: { active: true, host: currentUser.username }
          })
        }, 5000)
      } else {
        alert('Could not start stream: ' + (data.error || 'Server error'))
      }
    } catch (e) {
      alert('Error connecting to WebRTC signaling server')
    } finally {
      setLoading(false)
    }
  }

  const handleJoinStream = async () => {
    try {
      setLoading(true)
      const res = await fetch(
        `/api/livekit?room=${room.id}&username=${encodeURIComponent(currentUser.username)}&identity=${currentUser.id}`
      )
      const data = await res.json()
      
      if (data.token) {
        setLivekitToken(data.token)
        setIsWatching(true)
      } else {
        alert('Could not join stream: ' + (data.error || 'Server error'))
      }
    } catch (e) {
      alert('Error fetching WebRTC session token')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-chat">
      {/* Top Bar header */}
      <div className="h-14 border-b border-border flex items-center justify-between px-6 shrink-0 bg-sidebar/55 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <Hash className="w-5 h-5 text-slate-400" />
          <h2 className="font-extrabold text-white tracking-wide text-sm">{displayTitle}</h2>
          {streamActive && (
            <span className="flex items-center gap-1 ml-3 px-2 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/20 text-[10px] font-bold tracking-wider uppercase animate-pulse">
              <Tv className="w-3 h-3" /> Live
            </span>
          )}
        </div>

        {/* LiveKit Buttons */}
        <div className="flex items-center gap-2">
          {currentUser.role !== 'normal_user' && (
            <button
              onClick={handleGoLive}
              disabled={loading}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all shadow-md ${
                isLive
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/10'
              }`}
            >
              {isLive ? (
                <>
                  <VideoOff className="w-3.5 h-3.5" /> End Stream
                </>
              ) : (
                <>
                  <Video className="w-3.5 h-3.5" /> Go Live
                </>
              )}
            </button>
          )}

          {streamActive && !isLive && (
            <button
              onClick={isWatching ? () => setIsWatching(false) : handleJoinStream}
              disabled={loading}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                isWatching
                  ? 'bg-slate-800 text-slate-300 border border-slate-700'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md'
              }`}
            >
              {isWatching ? (
                <>
                  <X className="w-3.5 h-3.5" /> Leave Stream
                </>
              ) : (
                <>
                  <Tv className="w-3.5 h-3.5" /> Join Stream
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* WebRTC Video Viewport Panel */}
      {(isLive || isWatching) && livekitToken && (
        <div className="h-72 border-b border-border bg-black shrink-0 relative flex flex-col">
          <LiveKitRoom
            video={isLive}
            audio={isLive}
            token={livekitToken}
            serverUrl={process.env.NEXT_PUBLIC_LIVEKIT_URL}
            data-lk-theme="default"
            style={{ height: '100%' }}
          >
            <VideoConference />
            <RoomAudioRenderer />
          </LiveKitRoom>
          <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded text-xs text-white border border-white/10 z-10">
            Stream Host: <span className="font-bold text-indigo-400">{streamHost || currentUser.username}</span>
          </div>
        </div>
      )}

      {/* Scrollable Message Feed */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {messages.map((msg) => {
          const isMe = msg.user_id === currentUser.id
          const senderProfile = msg.profiles || { username: 'Unknown User', avatar_url: null, role: 'normal_user' }
          const canDelete = isMe || currentUser.role === 'admin_system'

          return (
            <div key={msg.id} className="group flex gap-3.5 items-start text-sm hover:bg-white/[0.01] -mx-6 px-6 py-1.5 rounded transition-all">
              <img
                src={senderProfile.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${senderProfile.username}`}
                alt=""
                className="w-10 h-10 rounded-xl bg-slate-800 shrink-0 border border-slate-700/30 object-cover"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="font-extrabold text-white text-[13px] tracking-wide hover:underline cursor-pointer">
                    {senderProfile.username}
                  </span>
                  <span className="text-[10px] text-slate-500 font-semibold">
                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {senderProfile.role === 'admin_system' && (
                    <span className="text-[9px] bg-indigo-500/10 text-indigo-400 font-bold border border-indigo-500/20 px-1 py-0.25 rounded uppercase">SYS</span>
                  )}
                  {senderProfile.role === 'admin' && (
                    <span className="text-[9px] bg-amber-500/10 text-amber-400 font-bold border border-amber-500/20 px-1 py-0.25 rounded uppercase">ADMIN</span>
                  )}
                </div>
                
                {/* Message Content */}
                <div className="text-slate-300 mt-1 leading-relaxed break-words font-medium">
                  {msg.content && <p>{msg.content}</p>}

                  {/* Render files dynamically */}
                  {msg.file_url && msg.file_type === 'image' && (
                    <div className="mt-2 rounded-lg overflow-hidden border border-border inline-block max-w-sm">
                      <img src={msg.file_url} alt="Attachment" className="max-h-60 object-contain hover:scale-[1.01] transition-transform duration-200" />
                    </div>
                  )}

                  {msg.file_url && msg.file_type === 'video' && (
                    <div className="mt-2 rounded-lg overflow-hidden border border-border inline-block max-w-md">
                      <video src={msg.file_url} controls className="max-h-60" />
                    </div>
                  )}

                  {msg.file_url && msg.file_type === 'voice' && (
                    <div className="mt-2 max-w-xs p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/50 flex items-center gap-3">
                      <span className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center shrink-0">
                        <Mic className="w-4 h-4 text-white" />
                      </span>
                      <audio src={msg.file_url} controls className="w-full h-8 scale-90" />
                    </div>
                  )}
                </div>
              </div>

              {/* Delete button */}
              {canDelete && (
                <button
                  onClick={() => handleDeleteMessage(msg.id)}
                  className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-all ml-auto self-center shrink-0"
                  title="Delete message"
                >
                  <Trash2 className="w-4.5 h-4.5" />
                </button>
              )}
            </div>
          )
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Input controls */}
      <div className="p-4 shrink-0 bg-sidebar/30 border-t border-border relative">
        
        {/* WEBCAM CAMERA CAPTURE */}
        {isCameraOpen && (
          <div className="absolute bottom-16 left-4 z-20 w-80 glass-panel rounded-xl overflow-hidden p-3 shadow-2xl">
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-bold text-slate-300 flex items-center gap-1">
                <Camera className="w-3.5 h-3.5" text-indigo-400 /> Camera
              </span>
              <button onClick={stopCamera} className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <video ref={cameraVideoRef} autoPlay playsInline className="w-full rounded-lg bg-black aspect-video object-cover mb-3" />
            <button
              onClick={captureSelfie}
              disabled={loading}
              className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs rounded-lg flex items-center justify-center gap-1 shadow-md shadow-indigo-600/15"
            >
              <Camera className="w-3.5 h-3.5" /> Capture Snapshot
            </button>
          </div>
        )}

        {/* VOICE RECORDING PANEL */}
        {isRecording && (
          <div className="absolute inset-x-4 bottom-16 z-20 p-3 glass-panel rounded-xl flex items-center justify-between shadow-2xl border-indigo-500/30">
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-full bg-rose-500 recording-pulse" />
              <span className="text-xs font-bold text-slate-300">
                Recording Voice Note: <span className="font-mono text-indigo-400 ml-1">
                  {Math.floor(audioDuration / 60)}:{(audioDuration % 60).toString().padStart(2, '0')}
                </span>
              </span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  if (mediaRecorder) {
                    mediaRecorder.stop()
                    setIsRecording(false)
                    clearInterval(durationInterval.current)
                  }
                }}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1 shadow-md shadow-rose-600/10"
              >
                <Square className="w-3 h-3" /> Stop & Send
              </button>
              <button
                onClick={() => {
                  if (mediaRecorder) {
                    setIsRecording(false)
                    clearInterval(durationInterval.current)
                    mediaRecorder.stream.getTracks().forEach(t => t.stop())
                  }
                }}
                className="px-3 py-1.5 bg-slate-800 text-slate-400 hover:text-white text-xs font-semibold rounded-lg"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSendMessage} className="flex gap-2 items-center">
          <label className="p-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/40 cursor-pointer transition-all shrink-0">
            <Paperclip className="w-5 h-5" />
            <input type="file" onChange={handleFileUpload} className="hidden" accept="image/*,video/*,audio/*" disabled={loading} />
          </label>

          <button
            type="button"
            onClick={isCameraOpen ? stopCamera : startCamera}
            disabled={loading}
            className={`p-2.5 rounded-lg transition-all shrink-0 ${
              isCameraOpen ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
            }`}
          >
            <Camera className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={isRecording ? stopRecording : startRecording}
            disabled={loading}
            className={`p-2.5 rounded-lg transition-all shrink-0 ${
              isRecording ? 'bg-rose-600 text-white shadow-md' : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
            }`}
          >
            <Mic className="w-5 h-5" />
          </button>

          <input
            type="text"
            placeholder={`Message #${displayTitle}`}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={loading}
            className="flex-1 px-4 py-2.5 rounded-lg text-sm text-white glass-input outline-none shrink min-w-0"
          />

          <button
            type="submit"
            disabled={loading || !inputText.trim()}
            className="p-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-600 text-white shadow-lg shadow-indigo-600/10 transition-all shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  )
}