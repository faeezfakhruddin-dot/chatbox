import { redirect } from 'next/navigation'
import { createClientServer } from '@/lib/supabase-server'
import AdminDashboard from '@/components/admin-dashboard'
import { Profile } from '@/lib/types'

export const dynamic = 'force-dynamic'

export default async function AdminPage() {
  const supabase = await createClientServer()

  // Get current session
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    redirect('/login')
  }

  // Get user profile role
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  if (!profile || (profile as Profile).role !== 'admin_system') {
    redirect('/chat')
  }

  return <AdminDashboard currentAdmin={profile as Profile} />
}
