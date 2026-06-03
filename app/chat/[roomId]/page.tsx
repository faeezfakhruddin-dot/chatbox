import { redirect } from 'next/navigation'
import { createClientServer } from '@/lib/supabase-server'
import ChatContainer from '@/components/chat-container'
import { Profile, Room } from '@/lib/types'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ roomId: string }>
}

export default async function RoomPage({ params }: PageProps) {
  const { roomId } = await params
  const supabase = await createClientServer()

  // Get active auth user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    redirect('/login')
  }

  // Load user profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  if (!profile) {
    redirect('/login')
  }

  // Validate room membership (System Admins bypass this constraint)
  const { data: membership, error: memberErr } = await supabase
    .from('room_members')
    .select('*')
    .eq('room_id', roomId)
    .eq('user_id', user.id)
    .single()

  const isSystemAdmin = (profile as Profile).role === 'admin_system'

  if (memberErr && !isSystemAdmin) {
    redirect('/chat')
  }

  // Fetch Room Info
  const { data: room } = await supabase
    .from('rooms')
    .select('*')
    .eq('id', roomId)
    .single()

  if (!room) {
    redirect('/chat')
  }

  // Handle display name resolution for DMs
  let displayTitle = room.name
  if (!room.is_group) {
    const { data: otherMember } = await supabase
      .from('room_members')
      .select('profiles(*)')
      .eq('room_id', roomId)
      .neq('user_id', user.id)
      .maybeSingle()

    if (otherMember && otherMember.profiles) {
      displayTitle = (otherMember.profiles as any).username
    } else {
      displayTitle = 'Direct Message'
    }
  }

  return (
    <ChatContainer
      room={room as Room}
      currentUser={profile as Profile}
      displayTitle={displayTitle || 'Chatroom'}
    />
  )
}
