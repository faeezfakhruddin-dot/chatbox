import { MessageSquare, Sparkles } from 'lucide-react'

export default function ChatLandingPage() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#11141d] relative">
      {/* Subtle details */}
      <div className="absolute top-[-20%] right-[-20%] w-[50%] h-[50%] bg-indigo-950/20 rounded-full blur-[140px] pointer-events-none" />

      <div className="max-w-md flex flex-col items-center">
        <div className="w-16 h-16 rounded-2xl bg-slate-800/60 border border-slate-700/50 flex items-center justify-center mb-6 shadow-xl relative">
          <MessageSquare className="w-8 h-8 text-indigo-400" />
          <span className="absolute -top-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full animate-ping" />
          <span className="absolute -top-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full" />
        </div>

        <h2 className="text-xl font-extrabold text-white tracking-wide">
          Select a channel or direct message
        </h2>
        <p className="text-sm text-slate-400 mt-2 max-w-xs leading-relaxed">
          Welcome to Chatbox! Pick a text channel or select a direct message from the sidebar to start collaborating.
        </p>

        <div className="mt-8 p-3 rounded-lg bg-indigo-950/10 border border-indigo-500/10 text-xs text-indigo-300 flex items-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0 text-indigo-400" />
          <span>Tip: Admins can trigger WebRTC live video streams!</span>
        </div>
      </div>
    </div>
  )
}
