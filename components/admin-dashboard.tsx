'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Profile, Room, UserRole } from '@/lib/types'
import { 
  Users, 
  MessageSquare, 
  Settings, 
  ArrowLeft, 
  ShieldAlert, 
  Trash2, 
  Check, 
  X,
  Lock,
  Globe
} from 'lucide-react'

export default function AdminDashboard({ currentAdmin }: { currentAdmin: Profile }) {
  const router = useRouter()
  const supabase = createClient()

  const [activeTab, setActiveTab] = useState<'users' | 'rooms' | 'toggles'>('users')
  const [users, setUsers] = useState<Profile[]>([])
  const [rooms, setRooms] = useState<Room[]>([])
  const [loading, setLoading] = useState(false)

  // Simulation toggles for system-wide configuration
  const [allowSignups, setAllowSignups] = useState(true)
  const [allowMedia, setAllowMedia] = useState(true)
  const [allowVideo, setAllowVideo] = useState(true)

  const fetchData = async () => {
    setLoading(true)
    // Fetch users
    const { data: usersData } = await supabase
      .from('profiles')
      .select('*')
      .order('username', { ascending: true })

    if (usersData) setUsers(usersData)

    // Fetch rooms
    const { data: roomsData } = await supabase
      .from('rooms')
      .select('*')
      .order('created_at', { ascending: false })

    if (roomsData) setRooms(roomsData)
    setLoading(false)
  }

  useEffect(() => {
    fetchData()
  }, [])

  const handleRoleChange = async (userId: string, newRole: UserRole) => {
    const { error } = await supabase
      .from('profiles')
      .update({ role: newRole })
      .eq('id', userId)

    if (error) {
      alert('Failed to change role: ' + error.message)
    } else {
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u))
      )
    }
  }

  const handleDeleteUser = async (userId: string) => {
    if (!confirm('Are you absolutely sure you want to delete this user? This will delete their authentication account, messages, and profile permanently.')) return

    try {
      setLoading(true)
      const res = await fetch('/api/admin/delete-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId })
      })
      const data = await res.json()
      
      if (data.success) {
        setUsers((prev) => prev.filter((u) => u.id !== userId))
        alert('User successfully deleted.')
      } else {
        alert('Deletion failed: ' + (data.error || 'Unknown error'))
      }
    } catch (e) {
      alert('Network error while deleting user')
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteRoom = async (roomId: string) => {
    if (!confirm('Are you sure you want to delete this room? All messages and attachments will be deleted.')) return

    const { error } = await supabase.from('rooms').delete().eq('id', roomId)
    if (error) {
      alert('Could not delete room: ' + error.message)
    } else {
      setRooms((prev) => prev.filter((r) => r.id !== roomId))
      alert('Room successfully deleted.')
    }
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#08090c] text-white">
      {/* Top Header */}
      <div className="h-14 border-b border-border flex items-center justify-between px-6 shrink-0 bg-[#0e1117] relative">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push('/chat')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-indigo-400" />
            <h1 className="font-extrabold text-white text-sm tracking-wide">SYSTEM ADMINISTRATION CONSOLE</h1>
          </div>
        </div>
        <div className="text-xs text-indigo-400 font-bold bg-indigo-500/10 border border-indigo-500/20 px-2.5 py-1 rounded-full uppercase">
          Administrator Mode
        </div>
      </div>

      {/* Admin dashboard body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Side Tabs */}
        <div className="w-56 bg-[#0c0e14]/50 border-r border-border shrink-0 p-3 space-y-1">
          <button
            onClick={() => setActiveTab('users')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-left transition-all ${
              activeTab === 'users' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800/30'
            }`}
          >
            <Users className="w-4 h-4" /> User Management
          </button>
          <button
            onClick={() => setActiveTab('rooms')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-left transition-all ${
              activeTab === 'rooms' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800/30'
            }`}
          >
            <MessageSquare className="w-4 h-4" /> Room Management
          </button>
          <button
            onClick={() => setActiveTab('toggles')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-left transition-all ${
              activeTab === 'toggles' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800/30'
            }`}
          >
            <Settings className="w-4 h-4" /> Feature Toggles
          </button>
        </div>

        {/* Right Active Tab Content */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#11141d]">
          {activeTab === 'users' && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-white mb-2">Registered System Users ({users.length})</h2>
              <div className="overflow-x-auto rounded-xl border border-border bg-[#0c0e14]/40">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-slate-900/40 text-slate-400 font-bold uppercase tracking-wider">
                      <th className="p-3.5">User</th>
                      <th className="p-3.5">Email</th>
                      <th className="p-3.5">Current Role</th>
                      <th className="p-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {users.map((user) => (
                      <tr key={user.id} className="hover:bg-white/[0.01] transition-colors">
                        <td className="p-3.5 flex items-center gap-3">
                          <img
                            src={user.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${user.username}`}
                            className="w-8 h-8 rounded-lg bg-slate-800 object-cover border border-slate-700/40"
                            alt=""
                          />
                          <span className="font-bold text-white text-sm">{user.username}</span>
                        </td>
                        <td className="p-3.5 text-slate-300 font-medium">{user.email}</td>
                        <td className="p-3.5">
                          {user.id === currentAdmin.id ? (
                            <span className="text-[10px] bg-indigo-500/20 text-indigo-400 font-bold border border-indigo-500/35 px-2 py-0.5 rounded">
                              System Admin (Self)
                            </span>
                          ) : (
                            <select
                              value={user.role}
                              onChange={(e) => handleRoleChange(user.id, e.target.value as UserRole)}
                              className="bg-[#161a24] text-white border border-border rounded px-2.5 py-1 outline-none text-xs"
                            >
                              <option value="normal_user">Normal User</option>
                              <option value="admin">Admin</option>
                              <option value="admin_system">System Admin</option>
                            </select>
                          )}
                        </td>
                        <td className="p-3.5 text-right">
                          {user.id !== currentAdmin.id && (
                            <button
                              onClick={() => handleDeleteUser(user.id)}
                              disabled={loading}
                              className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-all"
                              title="Ban and Delete User"
                            >
                              <Trash2 className="w-4.5 h-4.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'rooms' && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-white mb-2">Active Channels & Chatrooms ({rooms.length})</h2>
              <div className="overflow-x-auto rounded-xl border border-border bg-[#0c0e14]/40">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-slate-900/40 text-slate-400 font-bold uppercase tracking-wider">
                      <th className="p-3.5">Room ID</th>
                      <th className="p-3.5">Type</th>
                      <th className="p-3.5">Room Name</th>
                      <th className="p-3.5">Created At</th>
                      <th className="p-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {rooms.map((room) => (
                      <tr key={room.id} className="hover:bg-white/[0.01] transition-colors">
                        <td className="p-3.5 font-mono text-[10px] text-indigo-300">{room.id}</td>
                        <td className="p-3.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            room.is_group 
                              ? 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/20' 
                              : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/20'
                          }`}>
                            {room.is_group ? 'Channel' : 'Direct Message'}
                          </span>
                        </td>
                        <td className="p-3.5 text-white font-bold">{room.name || 'DM (1-on-1)'}</td>
                        <td className="p-3.5 text-slate-400">{new Date(room.created_at).toLocaleDateString()}</td>
                        <td className="p-3.5 text-right">
                          <button
                            onClick={() => handleDeleteRoom(room.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-all"
                            title="Delete Room"
                          >
                            <Trash2 className="w-4.5 h-4.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'toggles' && (
            <div className="space-y-6 max-w-xl">
              <div>
                <h2 className="text-base font-bold text-white">System Feature Management</h2>
                <p className="text-xs text-slate-400 mt-1">Configure environment feature flags and security overrides.</p>
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-xl border border-border bg-[#0c0e14]/40 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                      <Globe className="w-4 h-4 text-indigo-400" /> Open Account Registration
                    </h3>
                    <p className="text-[11px] text-slate-400">Allow guests and public users to create accounts.</p>
                  </div>
                  <button
                    onClick={() => setAllowSignups(!allowSignups)}
                    className={`w-12 h-6 rounded-full transition-colors relative ${allowSignups ? 'bg-indigo-600' : 'bg-slate-800'}`}
                  >
                    <span className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${allowSignups ? 'right-1' : 'left-1'}`} />
                  </button>
                </div>

                <div className="p-4 rounded-xl border border-border bg-[#0c0e14]/40 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-indigo-400" /> Unified Media Uploads
                    </h3>
                    <p className="text-[11px] text-slate-400">Enable voice notes, camera captures, and image attachments.</p>
                  </div>
                  <button
                    onClick={() => setAllowMedia(!allowMedia)}
                    className={`w-12 h-6 rounded-full transition-colors relative ${allowMedia ? 'bg-indigo-600' : 'bg-slate-800'}`}
                  >
                    <span className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${allowMedia ? 'right-1' : 'left-1'}`} />
                  </button>
                </div>

                <div className="p-4 rounded-xl border border-border bg-[#0c0e14]/40 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                      <Lock className="w-4 h-4 text-indigo-400" /> WebRTC Live Streaming
                    </h3>
                    <p className="text-[11px] text-slate-400">Allow administrators to publish camera and screen shares.</p>
                  </div>
                  <button
                    onClick={() => setAllowVideo(!allowVideo)}
                    className={`w-12 h-6 rounded-full transition-colors relative ${allowVideo ? 'bg-indigo-600' : 'bg-slate-800'}`}
                  >
                    <span className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${allowVideo ? 'right-1' : 'left-1'}`} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
