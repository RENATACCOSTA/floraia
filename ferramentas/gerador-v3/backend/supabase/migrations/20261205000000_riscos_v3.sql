-- Jardim de Pontos · motor de riscos v3 · estrutura do banco (Supabase/Postgres)
-- Fotos e riscos ficam em buckets PRIVADOS; o app só recebe URLs assinadas e temporárias.

create type public.risco_status as enum ('queued','analyzing','directing','generating','evaluating','approved','needs_review','failed','cancelled');

create table public.risco_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null,
  status public.risco_status not null default 'queued',
  style_id text not null,
  difficulty text not null check (difficulty in ('iniciante','intermediario','avancado')),
  hoop_cm numeric(5,1) not null check (hoop_cm between 8 and 40),
  decorations jsonb not null default '{"allowed":false,"items":[]}',
  preferences jsonb not null default '{}',
  photo_path text,                              -- bucket fotos (apagado na exclusão ou pela retenção)
  analysis jsonb, direction jsonb,
  result_path text,                             -- bucket riscos
  result_attempt int, result_score int,
  client_approved_at timestamptz,
  prompt_version text,
  image_provider text, image_model text, vision_model text,
  cost_usd numeric(10,4) not null default 0,
  cost_complete boolean not null default true,  -- false quando algum provedor não informou o custo
  error text,
  -- estado para retomar o processamento em etapas (cada etapa = uma chamada curta da função)
  attempts_done int not null default 0,
  next_corrections jsonb not null default '[]',
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (user_id, idempotency_key)             -- o mesmo pedido repetido não gera (nem cobra) duas vezes
);
create index on public.risco_generations (user_id, created_at desc);

create table public.risco_attempts (
  id bigserial primary key,
  generation_id uuid not null references public.risco_generations(id) on delete cascade,
  n int not null,
  provider text not null, model text not null, prompt_version text not null,
  prompt text not null,
  image_path text,
  deterministic jsonb, quality jsonb,
  score int, approved boolean not null default false,
  cost_usd numeric(10,4), duration_ms int, error text,
  created_at timestamptz not null default now(),
  unique (generation_id, n)
);

-- Segurança: a cliente só LÊ o que é dela; escrita só pela função do servidor (service role).
alter table public.risco_generations enable row level security;
alter table public.risco_attempts enable row level security;
create policy "ler minhas gerações" on public.risco_generations for select using (auth.uid() = user_id);
create policy "ler tentativas das minhas gerações" on public.risco_attempts for select
  using (exists (select 1 from public.risco_generations g where g.id = generation_id and g.user_id = auth.uid()));

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create trigger risco_generations_touch before update on public.risco_generations for each row execute function public.touch_updated_at();

-- Buckets privados. Caminho das fotos: fotos/<user_id>/<arquivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('fotos', 'fotos', false, 15728640, array['image/jpeg','image/png','image/webp']),
  ('riscos', 'riscos', false, 52428800, array['image/png','image/svg+xml','application/pdf']),
  ('marca', 'marca', false, 15728640, array['image/png','image/jpeg'])
on conflict (id) do nothing;

create policy "enviar minhas fotos" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "ver minhas fotos" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "apagar minhas fotos" on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "ver meus riscos" on storage.objects for select to authenticated
  using (bucket_id = 'riscos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Limite de uso por hora (proteção contra abuso); a função consulta antes de criar
create or replace function public.risco_recent_count(uid uuid, minutes int) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.risco_generations where user_id = uid and created_at > now() - make_interval(mins => minutes)
$$;
revoke all on function public.risco_recent_count(uuid, int) from public, anon, authenticated;

-- Retenção (LGPD): gerações com foto mais antiga que N dias. A função do servidor apaga os arquivos
-- do Storage e depois limpa photo_path (Storage não deve ser apagado direto por SQL).
create or replace view public.risco_photos_to_purge as
  select id, user_id, photo_path from public.risco_generations
  where photo_path is not null and created_at < now() - interval '30 days';

-- Trava curta por geração: impede duas chamadas processando a mesma etapa ao mesmo tempo
create or replace function public.risco_claim(gid uuid, seconds int) returns boolean language sql volatile security definer set search_path = public as $$
  update public.risco_generations set locked_until = now() + make_interval(secs => seconds)
  where id = gid and (locked_until is null or locked_until < now())
    and status in ('queued','analyzing','directing','generating','evaluating')
  returning true
$$;
create or replace function public.risco_release(gid uuid) returns void language sql volatile security definer set search_path = public as $$
  update public.risco_generations set locked_until = null where id = gid
$$;
revoke all on function public.risco_claim(uuid, int) from public, anon, authenticated;
revoke all on function public.risco_release(uuid) from public, anon, authenticated;
