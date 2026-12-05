-- SoundSimilar: measured audio features per Deezer track (applied to the "soundsimilar" project).
create extension if not exists vector with schema extensions;

create table public.track_features (
  deezer_id        bigint primary key,
  title            text not null,
  artist           text not null,
  deezer_artist_id bigint,
  artwork          text,
  bpm              real,
  key              smallint check (key between 0 and 11),   -- pitch class, C = 0
  mode             smallint check (mode in (0, 1)),          -- 1 major, 0 minor
  key_strength     real,
  energy           real,
  brightness       real,
  onset_rate       real,
  pulse            real,
  chroma           real[],
  clap             extensions.halfvec(512) not null,         -- CLAP audio embedding
  aspects          jsonb not null default '{}',              -- vocals / beat / genre / mood / instruments profiles
  labels           jsonb not null default '{}',
  analyzer         text not null,
  analyzed_at      timestamptz not null default now()
);

create index track_features_artist_idx on public.track_features (deezer_artist_id);
create index track_features_clap_idx on public.track_features using hnsw (clap extensions.halfvec_cosine_ops);

-- Server-only: no public policies, so only the secret/service key can read or write.
alter table public.track_features enable row level security;
revoke all on public.track_features from anon, authenticated;

create function public.nearest_tracks(query extensions.halfvec(512), k int default 20, exclude bigint[] default '{}')
returns table (deezer_id bigint, distance real)
language sql stable security invoker set search_path = ''
as $$
  select t.deezer_id, (t.clap operator(extensions.<=>) query)::real as distance
  from public.track_features t
  where not (t.deezer_id = any (exclude))
  order by t.clap operator(extensions.<=>) query
  limit least(greatest(k, 1), 100);
$$;

revoke all on function public.nearest_tracks(extensions.halfvec, int, bigint[]) from public, anon, authenticated;
grant execute on function public.nearest_tracks(extensions.halfvec, int, bigint[]) to service_role;
