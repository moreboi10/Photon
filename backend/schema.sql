-- ============================================================================
-- PHOTON ("Your Personal AI Photographer") — Supabase PostgreSQL Schema
-- ============================================================================
-- Run this script in the Supabase SQL Editor to initialize tables, indexes,
-- Row Level Security (RLS) policies, and Storage buckets.
-- ============================================================================

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. profiles (auto-populated via on_auth_user_created trigger)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    full_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, email, phone, full_name, avatar_url)
    VALUES (
        NEW.id,
        NEW.email,
        NULLIF(COALESCE(NEW.phone, NEW.raw_user_meta_data ->> 'phone'), ''),
        NEW.raw_user_meta_data ->> 'full_name',
        NEW.raw_user_meta_data ->> 'avatar_url'
    )
    ON CONFLICT (id) DO UPDATE SET
        email = COALESCE(EXCLUDED.email, public.profiles.email),
        phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
        full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
        updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. picture_cards
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.picture_cards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT,
    source_type TEXT NOT NULL DEFAULT 'upload'
        CHECK (source_type IN ('explore', 'live', 'recreate', 'upload')),
    category TEXT NOT NULL,
    reference_image_path TEXT NOT NULL,
    pose_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    camera_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    lighting_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    style_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ai_instructions JSONB NOT NULL DEFAULT '{}'::jsonb,
    visibility TEXT NOT NULL DEFAULT 'private'
        CHECK (visibility IN ('private', 'public')),
    is_featured BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_picture_cards_visibility_featured
    ON public.picture_cards (visibility, is_featured, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_picture_cards_category
    ON public.picture_cards (category);
CREATE INDEX IF NOT EXISTS idx_picture_cards_owner
    ON public.picture_cards (owner_id);

-- ----------------------------------------------------------------------------
-- 3. saved_cards
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.saved_cards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    card_id UUID NOT NULL REFERENCES public.picture_cards(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_saved_cards_user_card UNIQUE (user_id, card_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_cards_user
    ON public.saved_cards (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. photo_sessions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.photo_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('live', 'recreate', 'chat')),
    reference_card_id UUID REFERENCES public.picture_cards(id) ON DELETE SET NULL,
    image_path TEXT,
    analysis_result JSONB NOT NULL DEFAULT '{}'::jsonb,
    messages JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_photo_sessions_user
    ON public.photo_sessions (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. card_interactions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.card_interactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    card_id UUID NOT NULL REFERENCES public.picture_cards(id) ON DELETE CASCADE,
    interaction_type TEXT NOT NULL
        CHECK (interaction_type IN ('view', 'like', 'recreate', 'save', 'share')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_card_interactions_card
    ON public.card_interactions (card_id, interaction_type);
CREATE INDEX IF NOT EXISTS idx_card_interactions_user
    ON public.card_interactions (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. shared_cards (direct card sharing between users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shared_cards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    card_id UUID NOT NULL REFERENCES public.picture_cards(id) ON DELETE CASCADE,
    message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shared_cards_recipient
    ON public.shared_cards (recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shared_cards_sender
    ON public.shared_cards (sender_id, created_at DESC);

-- ============================================================================
-- Row Level Security (RLS)
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.picture_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photo_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_cards ENABLE ROW LEVEL SECURITY;

-- profiles policies
CREATE POLICY "Public profiles are viewable by everyone"
    ON public.profiles FOR SELECT
    USING (true);

CREATE POLICY "Users can insert their own profile"
    ON public.profiles FOR INSERT
    WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update their own profile"
    ON public.profiles FOR UPDATE
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- picture_cards policies
CREATE POLICY "Public picture cards are viewable by everyone"
    ON public.picture_cards FOR SELECT
    USING (visibility = 'public' OR auth.uid() = owner_id);

CREATE POLICY "Authenticated users can insert their own picture cards"
    ON public.picture_cards FOR INSERT
    WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Users can update their own picture cards"
    ON public.picture_cards FOR UPDATE
    USING (auth.uid() = owner_id)
    WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Users can delete their own picture cards"
    ON public.picture_cards FOR DELETE
    USING (auth.uid() = owner_id);

-- saved_cards policies
CREATE POLICY "Users can view their own saved cards"
    ON public.saved_cards FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can save cards"
    ON public.saved_cards FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can unsave their own cards"
    ON public.saved_cards FOR DELETE
    USING (auth.uid() = user_id);

-- photo_sessions policies
CREATE POLICY "Users can view their own photo sessions"
    ON public.photo_sessions FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own photo sessions"
    ON public.photo_sessions FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own photo sessions"
    ON public.photo_sessions FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own photo sessions"
    ON public.photo_sessions FOR DELETE
    USING (auth.uid() = user_id);

-- card_interactions policies
CREATE POLICY "Users can view their own card interactions"
    ON public.card_interactions FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can log their own card interactions"
    ON public.card_interactions FOR INSERT
    WITH CHECK (auth.uid() = user_id);

-- shared_cards policies
CREATE POLICY "Recipients and senders can view shared cards"
    ON public.shared_cards FOR SELECT
    USING (auth.uid() = recipient_id OR auth.uid() = sender_id);

CREATE POLICY "Authenticated users can share cards as sender"
    ON public.shared_cards FOR INSERT
    WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Recipients or senders can delete shared cards"
    ON public.shared_cards FOR DELETE
    USING (auth.uid() = recipient_id OR auth.uid() = sender_id);

-- ============================================================================
-- Storage Buckets & Policies
-- ============================================================================
-- Creates two buckets:
--   1. private-photos (private) — user session uploads & personal captures
--   2. public-cards   (public)  — published / curated Picture Card images
--
-- Alternatively, you can create these in the Supabase Dashboard -> Storage:
--   - Bucket "private-photos": Public = OFF
--   - Bucket "public-cards":   Public = ON

INSERT INTO storage.buckets (id, name, public)
VALUES
    ('private-photos', 'private-photos', false),
    ('public-cards', 'public-cards', true)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS for public-cards (public read; authenticated users manage own folder)
CREATE POLICY "Public read access for public-cards"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'public-cards');

CREATE POLICY "Authenticated users can upload to public-cards"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'public-cards'
        AND auth.role() = 'authenticated'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

CREATE POLICY "Users can delete own objects in public-cards"
    ON storage.objects FOR DELETE
    USING (
        bucket_id = 'public-cards'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );

-- Storage RLS for private-photos (owner-only access under <user_id>/...)
CREATE POLICY "Users can read own objects in private-photos"
    ON storage.objects FOR SELECT
    USING (
        bucket_id = 'private-photos'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );

CREATE POLICY "Users can upload own objects in private-photos"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'private-photos'
        AND auth.role() = 'authenticated'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

CREATE POLICY "Users can delete own objects in private-photos"
    ON storage.objects FOR DELETE
    USING (
        bucket_id = 'private-photos'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );
