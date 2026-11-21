import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('task transactions, recurrence history and account isolation', async (suite) => {
  const db = new PGlite()
  const alice = randomUUID()
  const blair = randomUUID()
  const mutate = async (action, task, stepId = null, completed = null) => {
    const result = await db.query('select public.mutate_task($1,$2::jsonb,$3,$4) as tasks',
      [action, JSON.stringify(task), stepId, completed])
    return result.rows[0].tasks
  }
  const task = (overrides = {}) => ({
    id: randomUUID(), title: 'Review lecture notes', description: 'Chapter three',
    category: 'School', priority: 'High', due_date: '2026-11-17', estimated_minutes: 25,
    project_id: null, recurrence_rule: null, version: null,
    steps: [{ id: randomUUID(), title: 'Read notes', position: 0, completed_at: null }],
    ...overrides,
  })
  const records = async () => (await db.query('select public.task_records() as tasks')).rows[0].tasks
  const owner = (id) => db.exec(`set role authenticated; set request.jwt.claim.sub='${id}'`)
  let saved
  let project
  try {
    await db.exec(`create role anon; create role authenticated;create role service_role; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon, authenticated;
      insert into auth.users values ('${alice}'), ('${blair}');`)
    for (const file of (await readdir(new URL('../supabase/migrations/', import.meta.url))).sort()) {
      await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
    }
    await owner(alice)

    await suite.test('legacy records remain readable', async () => {
      await db.query("insert into public.tasks(title) values ('Existing task')")
      const [legacy] = await records()
      assert.equal(legacy.description, '')
      assert.deepEqual(legacy.steps, [])
      assert.equal(legacy.archived_at, null)
    })

    await suite.test('project creation and atomic task/subtask save', async () => {
      const draft = { id: randomUUID(), title: 'Psychology', notes: 'Semester work', due_date: '2026-12-01', version: 0 }
      project = (await db.query('select public.save_project($1::jsonb) as project', [JSON.stringify(draft)])).rows[0].project
      assert.equal(project.notes, 'Semester work')
      const input = task({ project_id: project.id })
      saved = (await mutate('save', input)).find((item) => item.id === input.id)
      assert.equal(saved.project_id, project.id)
      assert.equal(saved.description, input.description)
      assert.equal(saved.steps.length, 1)
      assert.ok(saved.category_id)
      assert.equal((await db.query('select count(*)::int as count from public.categories')).rows[0].count, 1)
    })

    await suite.test('edit, subtasks, archive/restore and stale edit denial', async () => {
      const outdated = saved
      saved = (await mutate('save', { ...saved, title: 'Updated task', steps: [...saved.steps,
        { id: randomUUID(), title: 'Review flashcards', position: 1, completed_at: null }] })).find((item) => item.id === saved.id)
      assert.equal(saved.steps.length, 2)
      await assert.rejects(mutate('save', outdated), /changed in another window/)
      saved = (await mutate('step', saved, saved.steps[0].id, true)).find((item) => item.id === saved.id)
      assert.ok(saved.steps[0].completed_at)
      assert.equal(saved.completed_at, null)
      saved = (await mutate('archive', saved, null, true)).find((item) => item.id === saved.id)
      assert.ok(saved.archived_at)
      await assert.rejects(mutate('complete', saved, null, true), /Restore this task/)
      saved = (await mutate('archive', saved, null, false)).find((item) => item.id === saved.id)
      assert.equal(saved.archived_at, null)
    })

    await suite.test('invalid subtask input rolls back the entire edit', async () => {
      await assert.rejects(mutate('save', { ...saved, title: 'Must roll back',
        steps: [...saved.steps, { id: randomUUID(), title: ' ', position: 2, completed_at: null }] }), /check constraint/)
      assert.equal((await records()).find((item) => item.id === saved.id).title, 'Updated task')
    })

    await suite.test('project edits reject stale versions and task project assignment can be removed', async () => {
      const updated = (await db.query('select public.save_project($1::jsonb) as project',
        [JSON.stringify({ ...project, notes: 'Revised notes' })])).rows[0].project
      assert.equal(updated.notes, 'Revised notes')
      await assert.rejects(db.query('select public.save_project($1::jsonb)', [JSON.stringify(project)]), /changed in another window/)
      saved = (await mutate('save', { ...saved, project_id: null })).find((item) => item.id === saved.id)
      assert.equal(saved.project_id, null)
      saved = (await mutate('save', { ...saved, project_id: project.id })).find((item) => item.id === saved.id)
      assert.equal(saved.project_id, project.id)
    })

    await suite.test('daily/weekly/monthly recurrence creates separate incomplete tasks and handles retries', async () => {
      for (const [rule, date, expected] of [
        ['daily', '2026-12-31', '2027-01-01'], ['weekly', '2026-12-28', '2027-01-04'],
        ['monthly', '2028-01-31', '2028-02-29'],
      ]) {
        const input = task({ recurrence_rule: rule, due_date: date })
        const initial = (await mutate('save', input)).find((item) => item.id === input.id)
        const completed = await mutate('complete', initial, null, true)
        const next = completed.find((item) => item.recurrence_id === initial.recurrence_id && item.id !== initial.id)
        assert.equal(next.due_date, expected)
        assert.equal(next.completed_at, null)
        assert.equal(next.steps[0].completed_at, null)
        assert.notEqual(next.steps[0].id, initial.steps[0].id)
        const repeated = await mutate('complete', initial, null, true)
        assert.equal(repeated.filter((item) => item.recurrence_id === initial.recurrence_id).length, 2)
        let first = repeated.find((item) => item.id === initial.id)
        first = (await mutate('complete', first, null, false)).find((item) => item.id === initial.id)
        const again = await mutate('complete', first, null, true)
        assert.equal(again.filter((item) => item.recurrence_id === initial.recurrence_id).length, 2)
        if (rule === 'monthly') {
          const afterFebruary = await mutate('complete', next, null, true)
          assert.ok(afterFebruary.some((item) => item.recurrence_id === initial.recurrence_id && item.due_date === '2028-03-31'))
        }
      }
    })

    await suite.test('recurrence preserves optional goal and milestone links', async () => {
      const goal = (await db.query("insert into public.goals(title) values ('Read more') returning id")).rows[0]
      const milestone = (await db.query("insert into public.milestones(goal_id,title) values ($1,'First book') returning id", [goal.id])).rows[0]
      const input = task({ recurrence_rule: 'daily' })
      await mutate('save', input)
      await db.query('update public.tasks set goal_id=$1,milestone_id=$2 where id=$3', [goal.id, milestone.id, input.id])
      const initial = (await records()).find((item) => item.id === input.id)
      const result = await mutate('complete', initial, null, true)
      const next = result.find((item) => item.recurrence_id === initial.recurrence_id && item.id !== initial.id)
      assert.equal(next.goal_id, goal.id)
      assert.equal(next.milestone_id, milestone.id)
      assert.equal((await db.query('select completed_at from public.goals where id=$1', [goal.id])).rows[0].completed_at, null)
    })

    await suite.test('two owners cannot mutate or link each other’s tasks/projects/subtasks', async () => {
      await owner(blair)
      assert.deepEqual(await records(), [])
      for (const action of ['delete', 'archive', 'complete', 'step']) {
        await assert.rejects(mutate(action, saved, saved.steps[0].id, true), /unavailable/)
      }
      await assert.rejects(mutate('save', task({ project_id: project.id })), /foreign key/)
      await assert.rejects(mutate('save', task({ steps: [saved.steps[0]] })), /row-level security|could not be saved/)
      assert.deepEqual(await records(), [])
      await db.exec('set role anon')
      await assert.rejects(records(), /permission denied/)
      await owner(alice)
    })

    await suite.test('deleting a task cascades its steps and unlinks its calendar block', async () => {
      await db.query("insert into public.calendar_events(title, starts_at, ends_at, task_id) values ('Block','2026-11-17T09:00Z','2026-11-17T10:00Z',$1)", [saved.id])
      const remaining = await mutate('delete', saved)
      assert.ok(!remaining.some((item) => item.id === saved.id))
      assert.equal((await db.query('select count(*)::int as count from public.task_steps where task_id=$1', [saved.id])).rows[0].count, 0)
      assert.equal((await db.query('select task_id from public.calendar_events')).rows[0].task_id, null)
    })
    await suite.test('project deletion is atomic, owner-scoped and removes every assigned task state', async () => {
      const draft = { id: randomUUID(), title: 'Delete this project', notes: '', due_date: null, version: 0 }
      const doomed = (await db.query('select public.save_project($1::jsonb) as project', [JSON.stringify(draft)])).rows[0].project
      const remove = async (version = doomed.version) => (await db.query('select public.delete_project($1,$2) as data', [doomed.id, version])).rows[0].data
      const ids = []
      for (const state of ['active', 'archived', 'completed']) {
        const input = task({ title: state, project_id: doomed.id, recurrence_rule: state === 'completed' ? 'daily' : null })
        let row = (await mutate('save', input)).find(t => t.id === input.id)
        if (state !== 'active') await mutate(state === 'archived' ? 'archive' : 'complete', row, null, true)
      }
      ids.push(...(await records()).filter(t => t.project_id === doomed.id).map(t => t.id))
      assert.equal(ids.length, 4)
      await db.query("insert into public.calendar_events(title,starts_at,ends_at,task_id) values('Project block','2026-11-19T09:00Z','2026-11-19T10:00Z',$1)", [ids[0]])
      await db.query("insert into public.reminders(title,remind_at,task_id) values('Task reminder',now(),$1)", [ids[0]])
      const outside = (await records()).filter(t => t.project_id !== doomed.id)
      await assert.rejects(remove(0), /changed in another window/)
      await owner(blair); await assert.rejects(remove(), /unavailable/)
      await db.exec('set role anon'); await assert.rejects(remove(), /permission denied/); await owner(alice)
      await db.exec(`reset role;create function public.abort_project_review() returns trigger language plpgsql as $$begin if old.id='${doomed.id}'::uuid then raise exception 'Review rollback'; end if; return old; end$$;
        create trigger abort_project_review before delete on public.projects for each row execute function public.abort_project_review();set role authenticated;`)
      await assert.rejects(remove(), /Review rollback/)
      assert.equal((await records()).filter(t => t.project_id === doomed.id).length, 4)
      assert.equal((await db.query("select task_id from public.calendar_events where title='Project block'")).rows[0].task_id, ids[0])
      await db.exec('reset role;drop trigger abort_project_review on public.projects;drop function public.abort_project_review();set role authenticated;')
      const result = await remove()
      assert.ok(!result.projects.some(p => p.id === doomed.id))
      assert.deepEqual(result.tasks, outside)
      assert.equal((await db.query('select count(*)::int as n from public.task_steps where task_id=any($1::uuid[])', [ids])).rows[0].n, 0)
      assert.equal(result.events.find(e => e.title === 'Project block').task_id, null)
      assert.ok(!result.reminders.some(r => r.title === 'Task reminder'))
      const empty = (await db.query('select public.save_project($1::jsonb) as project', [JSON.stringify({ ...draft, id: randomUUID() })])).rows[0].project
      await db.query('select public.delete_project($1,$2)', [empty.id, empty.version])
    })
  } finally {
    await db.close()
  }
})
