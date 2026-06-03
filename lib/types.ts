export type UserRole = 'normal_user' | 'admin' | 'admin_system';

export interface Profile {
  id: string;
  username: string;
  email: string;
  avatar_url: string | null;
  role: UserRole;
  created_at: string;
}

export interface Room {
  id: string;
  name: string | null;
  created_by: string | null;
  is_group: boolean;
  created_at: string;
}

export interface RoomMember {
  room_id: string;
  user_id: string;
  joined_at: string;
}

export interface Message {
  id: string;
  room_id: string;
  user_id: string;
  content: string | null;
  file_url: string | null;
  file_type: 'text' | 'image' | 'video' | 'voice' | null;
  created_at: string;
  // Join field helper
  profiles?: Profile;
}
