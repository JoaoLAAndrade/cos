-- Tasks and schedule (Phase 2 spec §7.1). Roles as in src/lib/auth/permissions.ts:
-- tasks.read is every member, tasks.write is owner, admin and pm. The field role
-- only moves the status of the tasks assigned to it.

create type public.task_status as enum ('todo', 'in_progress', 'done');

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  title text not null check (btrim(title) <> '' and length(title) <= 200),
  notes text check (length(notes) <= 5000),
  status public.task_status not null default 'todo',
  start_on date,
  due_on date,
  assignee_user_id uuid,
  assignee_contact_id uuid,
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  check (due_on >= start_on),
  check (assignee_user_id is null or assignee_contact_id is null),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id),
  -- an assignee is a member; whoever leaves the company leaves the task unassigned
  foreign key (organization_id, assignee_user_id)
    references public.memberships (organization_id, user_id) on delete set null (assignee_user_id),
  foreign key (organization_id, assignee_contact_id) references public.contacts (organization_id, id)
);

create index tasks_job_idx on public.tasks (organization_id, job_id, due_on);
create index tasks_assignee_user_idx on public.tasks (organization_id, assignee_user_id, due_on);
create index tasks_assignee_contact_idx on public.tasks (organization_id, assignee_contact_id);

-- Triggers -------------------------------------------------------------------

create trigger set_updated_at before update on public.tasks
  for each row execute function private.set_updated_at();

create function private.set_task_completed_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'done' then
    new.completed_at := null;
  elsif tg_op = 'INSERT' then
    new.completed_at := now();
  elsif old.status <> 'done' then
    new.completed_at := now();
  end if;
  return new;
end;
$$;

create trigger set_completed_at before insert or update of status on public.tasks
  for each row execute function private.set_task_completed_at();

-- SECURITY INVOKER: whoever assigns a task reads contacts.
create function private.require_sub_assignee() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.assignee_contact_id is not null and not exists (
    select 1 from public.contacts c
    where c.organization_id = new.organization_id
      and c.id = new.assignee_contact_id
      and c.type = 'sub'
  ) then
    raise exception 'assignee contact must be a sub' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger require_sub_assignee before insert or update of assignee_contact_id on public.tasks
  for each row execute function private.require_sub_assignee();

-- Column grants cannot tell app roles apart (all are `authenticated`), so the
-- rule "field changes only the status" is a trigger.
create function private.limit_task_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
    and not private.has_role(old.organization_id, array['owner', 'admin', 'pm']::public.app_role[])
    and (to_jsonb(new) - array['status', 'completed_at', 'updated_at'])
      is distinct from (to_jsonb(old) - array['status', 'completed_at', 'updated_at'])
  then
    raise exception 'permission denied: only the status of a task may change' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger limit_task_update before update on public.tasks
  for each row execute function private.limit_task_update();

revoke all on function private.set_task_completed_at() from public, anon, authenticated, service_role;
revoke all on function private.require_sub_assignee() from public, anon, authenticated, service_role;
revoke all on function private.limit_task_update() from public, anon, authenticated, service_role;

-- Privileges -----------------------------------------------------------------
-- completed_at is written by the trigger only; a task never moves to another job.

revoke all on public.tasks from public, anon, authenticated;
grant all on public.tasks to service_role;
grant select, delete on public.tasks to authenticated;
grant insert (organization_id, job_id, title, notes, status, start_on, due_on, assignee_user_id, assignee_contact_id, sort_order)
  on public.tasks to authenticated;
grant update (title, notes, status, start_on, due_on, assignee_user_id, assignee_contact_id, sort_order)
  on public.tasks to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.tasks enable row level security;

create policy tasks_select on public.tasks
  for select to authenticated
  using (private.is_member(organization_id));
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));
create policy tasks_update on public.tasks
  for update to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[])
    or (
      assignee_user_id = (select auth.uid())
      and private.has_role(organization_id, array['field']::public.app_role[])
    )
  )
  with check (
    private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[])
    or (
      assignee_user_id = (select auth.uid())
      and private.has_role(organization_id, array['field']::public.app_role[])
    )
  );
create policy tasks_delete on public.tasks
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));
