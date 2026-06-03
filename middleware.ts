import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refreshing session
  const { data: { user } } = await supabase.auth.getUser()

  const url = request.nextUrl.clone()

  // Define route rules
  const isChatRoute = url.pathname.startsWith('/chat')
  const isAdminRoute = url.pathname.startsWith('/admin')
  const isLoginRoute = url.pathname.startsWith('/login')
  const isRootRoute = url.pathname === '/'

  // Redirect to login if user is not logged in and attempts to access chat, admin, or root
  if (!user && (isChatRoute || isAdminRoute || isRootRoute)) {
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // Redirect to chat if logged-in user attempts to access login page
  if (user && (isLoginRoute || isRootRoute)) {
    url.pathname = '/chat'
    return NextResponse.redirect(url)
  }

  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
