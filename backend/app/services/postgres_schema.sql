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
