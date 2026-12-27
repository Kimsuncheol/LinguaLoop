CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_user_id text NOT NULL UNIQUE,
    display_name text NOT NULL,
    last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS courses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    title text NOT NULL,
    description text,
    target_language text NOT NULL,
    instruction_language text NOT NULL,
    level text,
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived'))
);

CREATE TABLE IF NOT EXISTS lessons (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    target_language text NOT NULL,
    title text NOT NULL,
    summary text
);

CREATE TABLE IF NOT EXISTS lesson_sources (
    source text NOT NULL,
    external_id text NOT NULL,
    lesson_id uuid NOT NULL REFERENCES lessons (id),
    source_url text,
    PRIMARY KEY (source, external_id)
);

CREATE TABLE IF NOT EXISTS course_lessons (
    course_id uuid NOT NULL REFERENCES courses (id),
    lesson_id uuid NOT NULL REFERENCES lessons (id),
    position integer NOT NULL CHECK (position > 0),
    PRIMARY KEY (course_id, lesson_id),
    UNIQUE (course_id, position)
);

CREATE TABLE IF NOT EXISTS course_enrollments (
    user_id uuid NOT NULL REFERENCES users (id),
    course_id uuid NOT NULL REFERENCES courses (id),
    enrolled_at timestamptz NOT NULL DEFAULT now(),
    last_opened_at timestamptz,
    PRIMARY KEY (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS lesson_progress (
    user_id uuid NOT NULL REFERENCES users (id),
    lesson_id uuid NOT NULL REFERENCES lessons (id),
    last_opened_at timestamptz,
    completed_at timestamptz,
    PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS expressions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id uuid NOT NULL REFERENCES lessons (id),
    position integer NOT NULL CHECK (position > 0),
    text text NOT NULL,
    reading text,
    meaning text,
    usage_note text,
    UNIQUE (lesson_id, position)
);

CREATE TABLE IF NOT EXISTS expression_examples (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    expression_id uuid NOT NULL REFERENCES expressions (id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position > 0),
    sentence text NOT NULL,
    reading text,
    translation text,
    UNIQUE (expression_id, position)
);

CREATE TABLE IF NOT EXISTS dialogue_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id uuid NOT NULL REFERENCES lessons (id),
    position integer NOT NULL CHECK (position > 0),
    speaker text,
    text text,
    reading text,
    translation text,
    CHECK (text IS NOT NULL OR translation IS NOT NULL),
    UNIQUE (lesson_id, position)
);

ALTER TABLE lesson_sources
    ADD COLUMN IF NOT EXISTS list_payload jsonb,
    ADD COLUMN IF NOT EXISTS publication_at timestamptz;

CREATE INDEX IF NOT EXISTS lesson_sources_list_order
    ON lesson_sources (source, publication_at DESC NULLS LAST, external_id)
    WHERE list_payload IS NOT NULL;

CREATE TABLE IF NOT EXISTS lesson_audio (
    clip_key text PRIMARY KEY,
    mp3 bytea NOT NULL
);

CREATE TABLE IF NOT EXISTS review_expressions (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    source text NOT NULL,
    external_id text NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, source, external_id),
    FOREIGN KEY (source, external_id) REFERENCES lesson_sources (source, external_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vocab_tracks (
    slug text PRIMARY KEY,
    title_ko text NOT NULL,
    language text NOT NULL CHECK (language IN ('en', 'ja')),
    entry_count integer NOT NULL DEFAULT 0,
    levels jsonb NOT NULL DEFAULT '[]'::jsonb,
    meta jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vocab_entries (
    track text NOT NULL REFERENCES vocab_tracks (slug) ON DELETE CASCADE,
    external_id text NOT NULL,
    language text NOT NULL CHECK (language IN ('en', 'ja')),
    level text NOT NULL,
    sort_order integer NOT NULL,
    headword text NOT NULL,
    reading text,
    ipa text,
    pos text,
    meaning_ko text,
    meaning_en text,
    payload jsonb NOT NULL,
    PRIMARY KEY (track, external_id)
);

CREATE INDEX IF NOT EXISTS vocab_entries_track_order_idx
    ON vocab_entries (track, sort_order);

CREATE INDEX IF NOT EXISTS vocab_entries_track_level_order_idx
    ON vocab_entries (track, level, sort_order);

CREATE INDEX IF NOT EXISTS vocab_entries_headword_lower_idx
    ON vocab_entries (track, lower(headword));

CREATE TABLE IF NOT EXISTS vocab_progress (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    track text NOT NULL,
    external_id text NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, track, external_id),
    FOREIGN KEY (track, external_id) REFERENCES vocab_entries (track, external_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS review_vocab (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    track text NOT NULL,
    external_id text NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, track, external_id),
    FOREIGN KEY (track, external_id) REFERENCES vocab_entries (track, external_id) ON DELETE CASCADE
);
