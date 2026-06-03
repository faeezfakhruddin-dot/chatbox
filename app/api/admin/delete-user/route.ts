import { createClient } from '@supabase/supabase-js'
import { createClientServer } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const supabaseServer = await createClientServer()

    // 1. Authenticate caller and assert system admin role
    const { data: { user: currentUser } } = await supabaseServer.auth.getUser()
    if (!currentUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data: profile } = await supabaseServer
      .from('profiles')
      .select('role')
      .eq('id', currentUser.id)
      .single()

    if (!profile || profile.role !== 'admin_system') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // 2. Extract target user identity
    const { userId } = await request.json()
    if (!userId) {
      return NextResponse.json({ error: 'User ID is required' }, { status: 400 })
    }

    // Protect against self deletion
    if (userId === currentUser.id) {
      return NextResponse.json({ error: 'Cannot delete your own administrator account.' }, { status: 400 })
    }

    // 3. Instantiate Supabase Service Client
    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    )

    // Execute user deletion
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Server error' }, { status: 500 })
  }
}
