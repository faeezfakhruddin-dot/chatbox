import { AccessToken } from 'livekit-server-sdk'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const room = searchParams.get('room')
  const username = searchParams.get('username')
  const identity = searchParams.get('identity')

  if (!room || !identity) {
    return NextResponse.json({ error: 'Missing parameters' }, { status: 400 })
  }

  const apiKey = process.env.LIVEKIT_API_KEY
  const apiSecret = process.env.LIVEKIT_API_SECRET
  const wsUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL

  if (!apiKey || !apiSecret || !wsUrl) {
    return NextResponse.json({ error: 'LiveKit server configuration is incomplete.' }, { status: 500 })
  }

  try {
    const at = new AccessToken(apiKey, apiSecret, {
      identity: identity,
      name: username || identity,
    })

    // Assign joins and stream privileges
    at.addGrant({
      roomJoin: true,
      room: room,
      canPublish: true,
      canSubscribe: true,
    })

    const token = await at.toJwt()

    return NextResponse.json({ token })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Token generation failed' }, { status: 500 })
  }
}
