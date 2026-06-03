import { redirect } from 'next/navigation'
import { createClientServer } from '@/lib/supabase-server'
import Sidebar from '@/components/sidebar'
import { Profile } from '@/lib/types'

export const dynamic = 'force-dynamic'

export default async function ChatLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClientServer()

  // Get active session
  const { data: { user }, error: authErr } = await supabase.auth.getUser()

  if (authErr || !user) {
    redirect('/login')
  }

  // Retrieve user profile
  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  if (profileErr || !profile) {
    // Attempt fallback in case trigger delay or error occurs
    const fallbackProfile: Profile = {
      id: user.id,
      username: user.email?.split('@')[0] || 'user',
      email: user.email || '',
      avatar_url: `https://api.dicebear.com/7.x/bottts/svg?seed=${user.id}`,
      role: 'normal_user',
      created_at: new Date().toISOString()
    }

    // Try creating profile
    await supabase.from('profiles').insert({
      id: fallbackProfile.id,
      username: fallbackProfile.username,
      email: fallbackProfile.email,
      avatar_url: fallbackProfile.avatar_url,
      role: fallbackProfile.role
    })

    return (
      <div className="flex h-screen w-screen bg-[#08090c] text-white overflow-hidden">
        <Sidebar userProfile={fallbackProfile} />
        <div className="flex-1 flex flex-col bg-[#11141d] overflow-hidden relative">
          {children}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen w-screen bg-[#08090c] text-white overflow-hidden">
      <Sidebar userProfile={profile as Profile} />
      <div className="flex-1 flex flex-col bg-[#11141d] overflow-hidden relative">
        {children}
      </div>
    </div>
  )
}
