'use client'

import { useEffect, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Profile, Room } from '@/lib/types'
import { 
  Hash, 
  MessageSquare, 
  Plus, 
  Settings, 
  LogOut, 
  Shield, 
  UserPlus, 
  Volume2, 
  HelpCircle,
  X
} from 'lucide-react'

export default function Sidebar({ userProfile }: { userProfile: Profile }) {
  const router = useRouter()
  const params = useParams()
  const activeRoomId = params?.roomId as string
  const supabase = createClient()

  const [channels, setChannels] = useState<Room[]>([])
  const [dms, setDms] = useState<{ room: Room; otherUser: { username: string; avatar_url: string | null } }[]>([])
  
  // Modals state
  const [showChannelModal, setShowChannelModal] = useState(false)
  const [newChannelName, setNewChannelName] = useState('')
  const [showDmModal, setShowDmModal] = useState(false)
  const [allUsers, setAllUsers] = useState<Profile[]>([])
  const [selectedUserIdForDm, setSelectedUserIdForDm] = useState('')
  const [loading, setLoading] = useState(false)

  // Fetch Rooms
  const fetchRooms = async () => {
    try {
      // Fetch rooms the user belongs to
      const { data: memberRooms, error: memberErr } = await supabase
        .from('room_members')
        .select('room_id')
        .eq('user_id', userProfile.id)

      if (memberErr || !memberRooms) return

      const roomIds = memberRooms.map(mr => mr.room_id)
      if (roomIds.length === 0) {
        setChannels([])
        setDms([])
        return
      }

      // Fetch room details
      const { data: rooms, error: roomsErr } = await supabase
        .from('rooms')
        .select('*')
        .in('id', roomIds)
        .order('created_at', { ascending: false })

      if (roomsErr || !rooms) return

      // Separate Channels and DMs
      const channelList = rooms.filter(r => r.is_group)
      setChannels(channelList)

      const dmList = rooms.filter(r => !r.is_group)
      
      // Fetch details of other members in the DM rooms
      const { data: dmMembers, error: dmMembersErr } = await supabase
        .from('room_members')
        .select(`
          room_id,
          profiles (
            id,
            username,
            avatar_url
          )
        `)
        .in('room_id', dmList.map(d => d.id))
        .neq('user_id', userProfile.id)

      if (!dmMembersErr && dmMembers) {
        const formattedDms = dmList.map(room => {
          const memberRecord = dmMembers.find((m: any) => m.room_id === room.id)
          const otherUser = memberRecord?.profiles as any || { username: 'Unknown User', avatar_url: null }
          return { room, otherUser }
        })
        setDms(formattedDms)
      }
    } catch (e) {
      console.error('Error fetching rooms', e)
    }
  }

  // Fetch users for DM selection
  const fetchAllUsers = async () => {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .neq('id', userProfile.id)
      .limit(50)
    if (data) setAllUsers(data)
  }

  useEffect(() => {
    fetchRooms()
    fetchAllUsers()

    // Subscribe to room memberships changes for real-time room updates
    const channel = supabase.channel('room-members-sidebar')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members' }, () => {
        fetchRooms()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => {
        fetchRooms()
      })
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [userProfile.id])

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newChannelName.trim()) return
    setLoading(true)

    // Insert room
    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .insert({
        name: newChannelName.trim(),
        is_group: true,
        created_by: userProfile.id
      })
      .select()
      .single()

    if (roomErr || !room) {
      console.error(roomErr)
      setLoading(false)
      return
    }

    // Insert room member (self)
    await supabase.from('room_members').insert({
      room_id: room.id,
      user_id: userProfile.id
    })

    setNewChannelName('')
    setShowChannelModal(false)
    setLoading(false)
    router.push(`/chat/${room.id}`)
  }

  const handleCreateDm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedUserIdForDm) return
    setLoading(true)

    // Check if DM room already exists between these two users
    // We can fetch room ids where both users are members
    const { data: myRooms } = await supabase.from('room_members').select('room_id').eq('user_id', userProfile.id)
    const { data: targetRooms } = await supabase.from('room_members').select('room_id').eq('user_id', selectedUserIdForDm)

    if (myRooms && targetRooms) {
      const commonRoomIds = myRooms
        .map(mr => mr.room_id)
        .filter(id => targetRooms.some(tr => tr.room_id === id))

      if (commonRoomIds.length > 0) {
        // Check if any of these common rooms is a 1-on-1 DM room
        const { data: dmRoom } = await supabase
          .from('rooms')
          .select('id')
          .in('id', commonRoomIds)
          .eq('is_group', false)
          .limit(1)
          .single()

        if (dmRoom) {
          setShowDmModal(false)
          setLoading(false)
          router.push(`/chat/${dmRoom.id}`)
          return;
        }
      }
    }

    // Create new DM room
    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .insert({
        is_group: false,
        created_by: userProfile.id
      })
      .select()
      .single()

    if (roomErr || !room) {
      console.error(roomErr)
      setLoading(false)
      return
    }

    // Add members (self and target)
    await supabase.from('room_members').insert([
      { room_id: room.id, user_id: userProfile.id },
      { room_id: room.id, user_id: selectedUserIdForDm }
    ])

    setSelectedUserIdForDm('')
    setShowDmModal(false)
    setLoading(false)
    router.push(`/chat/${room.id}`)
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  return (
    <aside className="w-64 flex flex-col bg-sidebar border-r border-border shrink-0 h-full relative">
      {/* Top Banner / Logo */}
      <div className="h-14 border-b border-border flex items-center justify-between px-4">
        <span className="font-bold text-white tracking-wide text-sm flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
          CHATBOX ENGINE
        </span>
        {userProfile.role === 'admin_system' && (
          <button
            onClick={() => router.push('/admin')}
            title="System Administration Dashboard"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/50 transition-colors"
          >
            <Shield className="w-4 h-4 text-indigo-400" />
          </button>
        )}
      </div>

      {/* Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-2 py-4 space-y-6">
        {/* CHANNELS SECTION */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-400 px-2 tracking-widest uppercase">
            <span>TEXT CHANNELS</span>
            {userProfile.role !== 'normal_user' && (
              <button
                onClick={() => setShowChannelModal(true)}
                className="hover:text-white p-0.5 rounded transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="space-y-0.5 pt-2">
            {channels.map((chan) => (
              <button
                key={chan.id}
                onClick={() => router.push(`/chat/${chan.id}`)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm text-left transition-all ${
                  activeRoomId === chan.id
                    ? 'bg-indigo-600 text-white shadow-sm font-semibold'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                }`}
              >
                <Hash className="w-4 h-4 shrink-0" />
                <span className="truncate">{chan.name}</span>
              </button>
            ))}
            {channels.length === 0 && (
              <p className="text-[11px] text-slate-500 italic px-2.5 py-1.5">No channels yet.</p>
            )}
          </div>
        </div>

        {/* DIRECT MESSAGES SECTION */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-400 px-2 tracking-widest uppercase">
            <span>DIRECT MESSAGES</span>
            <button
              onClick={() => setShowDmModal(true)}
              className="hover:text-white p-0.5 rounded transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-0.5 pt-2">
            {dms.map(({ room, otherUser }) => (
              <button
                key={room.id}
                onClick={() => router.push(`/chat/${room.id}`)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm text-left transition-all ${
                  activeRoomId === room.id
                    ? 'bg-indigo-600 text-white shadow-sm font-semibold'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                }`}
              >
                <img
                  src={otherUser.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${otherUser.username}`}
                  alt=""
                  className="w-5 h-5 rounded-full bg-slate-800 object-cover shrink-0"
                />
                <span className="truncate">{otherUser.username}</span>
              </button>
            ))}
            {dms.length === 0 && (
              <p className="text-[11px] text-slate-500 italic px-2.5 py-1.5">Start a conversation!</p>
            )}
          </div>
        </div>
      </div>

      {/* User Banner at Bottom */}
      <div className="p-3 bg-[#0a0c12]/80 border-t border-border flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative">
            <img
              src={userProfile.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${userProfile.username}`}
              alt=""
              className="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700/50 object-cover"
            />
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full border border-[#0c0e14]" />
          </div>
          <div className="min-w-0 flex flex-col">
            <span className="text-sm font-bold text-white truncate">{userProfile.username}</span>
            <span className="text-[10px] text-indigo-400 font-medium tracking-wide flex items-center gap-0.5">
              {userProfile.role === 'admin_system' ? 'System Admin' : userProfile.role === 'admin' ? 'Admin' : 'Member'}
            </span>
          </div>
        </div>
        <button
          onClick={handleLogout}
          title="Log Out"
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      {/* CREATE CHANNEL MODAL */}
      {showChannelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="glass-panel w-full max-w-sm rounded-xl p-5 relative shadow-2xl">
            <button
              onClick={() => setShowChannelModal(false)}
              className="absolute top-3 right-3 text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-base font-bold text-white mb-4">Create Channel</h3>
            <form onSubmit={handleCreateChannel} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-400">CHANNEL NAME</label>
                <input
                  type="text"
                  placeholder="announcements"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                  className="w-full mt-1.5 px-3 py-2 rounded-lg text-sm text-white glass-input outline-none"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm rounded-lg transition-all"
              >
                {loading ? 'Creating...' : 'Create'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* CREATE DM MODAL */}
      {showDmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="glass-panel w-full max-w-sm rounded-xl p-5 relative shadow-2xl">
            <button
              onClick={() => setShowDmModal(false)}
              className="absolute top-3 right-3 text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-base font-bold text-white mb-4">New Direct Message</h3>
            <form onSubmit={handleCreateDm} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-400">SELECT USER</label>
                <select
                  value={selectedUserIdForDm}
                  onChange={(e) => setSelectedUserIdForDm(e.target.value)}
                  className="w-full mt-1.5 px-3 py-2 rounded-lg text-sm text-white bg-[#161a24] border border-border outline-none"
                  required
                >
                  <option value="">-- Choose User --</option>
                  {allUsers.map(user => (
                    <option key={user.id} value={user.id}>
                      {user.username} ({user.role})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={loading || !selectedUserIdForDm}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-800 text-white font-semibold text-sm rounded-lg transition-all"
              >
                {loading ? 'Starting Chat...' : 'Start Chat'}
              </button>
            </form>
          </div>
        </div>
      )}
    </aside>
  )
}
