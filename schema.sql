-- Create custom user role enum
CREATE TYPE public.user_role AS ENUM ('normal_user', 'admin', 'admin_system');

-- Create profiles table (linked to Auth)
CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT UNIQUE NOT NULL,
    email TEXT NOT NULL,
    avatar_url TEXT,
    role public.user_role NOT NULL DEFAULT 'normal_user'::public.user_role,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Create rooms table
CREATE TABLE public.rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    is_group BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Create room members junction table
CREATE TABLE public.room_members (
    room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, user_id)
);

-- Create messages table
CREATE TABLE public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL NOT NULL,
    content TEXT,
    file_url TEXT,
    file_type TEXT CHECK (file_type IN ('text', 'image', 'video', 'voice')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Helper Security Definer functions to avoid policy recursion
CREATE OR REPLACE FUNCTION public.is_admin_system()
RETURNS BOOLEAN SECURITY DEFINER AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin_system'::public.user_role
  );
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.is_admin_or_system()
RETURNS BOOLEAN SECURITY DEFINER AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin'::public.user_role, 'admin_system'::public.user_role)
  );
END;
$$ LANGUAGE plpgsql;

-- Trigger to create a public profile when a user signs up in auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  is_first BOOLEAN;
  assigned_role public.user_role;
BEGIN
  -- If it's the very first user, make them system admin. Otherwise, default to normal_user.
  SELECT NOT EXISTS (SELECT 1 FROM public.profiles) INTO is_first;
  IF is_first THEN
    assigned_role := 'admin_system'::public.user_role;
  ELSE
    assigned_role := COALESCE(
      (new.raw_user_meta_data->>'role')::public.user_role,
      'normal_user'::public.user_role
    );
  END IF;

  INSERT INTO public.profiles (id, username, email, avatar_url, role)
  VALUES (
    new.id,
    COALESCE(
      new.raw_user_meta_data->>'username',
      substring(new.email from '^[^@]+')
    ),
    new.email,
    COALESCE(
      new.raw_user_meta_data->>'avatar_url',
      'https://api.dicebear.com/7.x/bottts/svg?seed=' || new.id
    ),
    assigned_role
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Enable Row Level Security (RLS) on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- Profiles Policies
CREATE POLICY "Allow authenticated read on profiles" ON public.profiles
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "Allow users to edit their own profile" ON public.profiles
    FOR UPDATE TO authenticated USING (auth.uid() = id);

CREATE POLICY "System Admin full access on profiles" ON public.profiles
    FOR ALL TO authenticated USING (public.is_admin_system());

-- Rooms Policies
CREATE POLICY "Read rooms that user belongs to" ON public.rooms
    FOR SELECT TO authenticated
    USING (
      public.is_admin_system() OR
      EXISTS (
        SELECT 1 FROM public.room_members
        WHERE room_members.room_id = id AND room_members.user_id = auth.uid()
      )
    );

CREATE POLICY "Group creation restricted to Admins" ON public.rooms
    FOR INSERT TO authenticated
    WITH CHECK (
      (is_group = false) OR public.is_admin_or_system()
    );

CREATE POLICY "Room deletion restricted to Admin creator or System Admin" ON public.rooms
    FOR DELETE TO authenticated
    USING (
      public.is_admin_system() OR
      (created_by = auth.uid() AND public.is_admin_or_system())
    );

-- Room Members Policies
CREATE POLICY "Read members for rooms user belongs to" ON public.room_members
    FOR SELECT TO authenticated
    USING (
      public.is_admin_system() OR
      EXISTS (
        SELECT 1 FROM public.room_members rm
        WHERE rm.room_id = room_members.room_id AND rm.user_id = auth.uid()
      )
    );

CREATE POLICY "Allow adding members to rooms" ON public.room_members
    FOR INSERT TO authenticated
    WITH CHECK (
      public.is_admin_system() OR
      user_id = auth.uid() OR
      EXISTS (
        SELECT 1 FROM public.rooms r
        WHERE r.id = room_id AND (r.created_by = auth.uid() OR public.is_admin_or_system())
      )
    );

CREATE POLICY "Allow leaving room or kicking member" ON public.room_members
    FOR DELETE TO authenticated
    USING (
      user_id = auth.uid() OR
      public.is_admin_system() OR
      EXISTS (
        SELECT 1 FROM public.rooms r
        WHERE r.id = room_id AND (r.created_by = auth.uid() OR public.is_admin_or_system())
      )
    );

-- Messages Policies
CREATE POLICY "Read messages in joined rooms" ON public.messages
    FOR SELECT TO authenticated
    USING (
      public.is_admin_system() OR
      EXISTS (
        SELECT 1 FROM public.room_members
        WHERE room_members.room_id = messages.room_id AND room_members.user_id = auth.uid()
      )
    );

CREATE POLICY "Insert messages in joined rooms as self" ON public.messages
    FOR INSERT TO authenticated
    WITH CHECK (
      user_id = auth.uid() AND
      EXISTS (
        SELECT 1 FROM public.room_members
        WHERE room_members.room_id = messages.room_id AND room_members.user_id = auth.uid()
      )
    );

CREATE POLICY "Modify or delete messages as sender or system admin" ON public.messages
    FOR ALL TO authenticated
    USING (
      user_id = auth.uid() OR public.is_admin_system()
    );

-- Storage Integration setup
-- Inject storage bucket details
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', false)
ON CONFLICT (id) DO NOTHING;

-- Helper to extract room_id from path 'rooms/{room_id}/{filename}'
CREATE OR REPLACE FUNCTION public.get_room_id_from_path(name text)
RETURNS UUID AS $$
DECLARE
  parts text[];
BEGIN
  parts := string_to_array(name, '/');
  IF parts[1] = 'rooms' AND array_length(parts, 1) >= 2 THEN
    RETURN parts[2]::uuid;
  END IF;
  RETURN NULL;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Storage Objects Policies
CREATE POLICY "Allow room members to read media files" ON storage.objects
    FOR SELECT TO authenticated
    USING (
      bucket_id = 'chat-media' AND (
        public.is_admin_system() OR
        EXISTS (
          SELECT 1 FROM public.room_members
          WHERE room_members.room_id = public.get_room_id_from_path(name)
          AND room_members.user_id = auth.uid()
        )
      )
    );

CREATE POLICY "Allow room members to upload media files" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'chat-media' AND
      EXISTS (
        SELECT 1 FROM public.room_members
        WHERE room_members.room_id = public.get_room_id_from_path(name)
        AND room_members.user_id = auth.uid()
      )
    );

CREATE POLICY "Allow room members or system admins to delete media files" ON storage.objects
    FOR DELETE TO authenticated
    USING (
      bucket_id = 'chat-media' AND (
        public.is_admin_system() OR
        EXISTS (
          SELECT 1 FROM public.room_members
          WHERE room_members.room_id = public.get_room_id_from_path(name)
          AND room_members.user_id = auth.uid()
        )
      )
    );
