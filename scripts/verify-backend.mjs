import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'

// Run with: node --env-file=.env scripts/verify-backend.mjs
// Uses public credentials and disposable anonymous users, never a service-role key.
const url = process.env.VITE_SUPABASE_URL
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const secrets = [publishableKey].filter(Boolean)
const clients = []
const actors = []
const checks = []
const columns = 'id,plot,owner_id,creator_name,name,prompt,design,is_demo,created_at'
const validPlots = Array.from({ length: 36 }, (_, index) => index)
const marker = `Backend verification ${Date.now()}`
const design = {
  kind: 'house',
  color: '#c9704f',
  roofColor: '#536b60',
  accentColor: '#f5d491',
  floors: 2,
  roof: 'pitched',
  decoration: 'garden',
  sign: 'Verification',
}

function describe(error) {
  let message = error instanceof Error ? error.message : String(error?.message ?? error)
  for (const secret of secrets) message = message.replaceAll(secret, '[redacted]')
  return message
}

function requireSuccess(result, label) {
  if (result.error) throw new Error(`${label}: ${describe(result.error)}`)
  return result.data
}

function pass(label) {
  checks.push(label)
  console.log(`PASS ${label}`)
}

function client() {
  const instance = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init = {}) => fetch(input, {
        ...init,
        signal: AbortSignal.any([init.signal, AbortSignal.timeout(15_000)].filter(Boolean)),
      }),
    },
  })
  clients.push(instance)
  return instance
}

async function readCity(reader) {
  return requireSuccess(await reader.from('buildings').select(columns).order('plot'), 'Read public city')
}

async function readBuilding(reader, id) {
  return requireSuccess(await reader.from('buildings').select(columns).eq('id', id).maybeSingle(), 'Read building')
}

async function anonymousActor(label) {
  const instance = client()
  const result = await instance.auth.signInAnonymously()
  const data = requireSuccess(result, `${label} anonymous sign-in must be enabled`)
  assert.ok(data.user?.id && data.session?.access_token, `${label} must receive a real authenticated session`)
  secrets.push(data.session.access_token, data.session.refresh_token)
  const actor = { label, client: instance, userId: data.user.id }
  actors.push(actor)
  assert.equal(data.user.is_anonymous, true, `${label} must be anonymous`)
  return actor
}

function claim(actor, plot) {
  return actor.client.rpc('claim_plot', {
    p_plot: plot,
    p_creator_name: actor.label,
    p_name: marker,
    p_prompt: 'A small garden house for an automated integration check.',
    p_design: design,
  })
}

function rpcBuilding(data, label) {
  const row = Array.isArray(data) ? data[0] : data
  assert.ok(row?.id && Number.isInteger(row.plot), `${label} must return a building`)
  if (Array.isArray(data)) assert.equal(data.length, 1, `${label} must return exactly one building`)
  return row
}

function watchInsert(observer, plot) {
  let resolveInsert
  let resolvePostgresReady
  let rejectPostgresReady
  const received = new Promise((resolve) => { resolveInsert = resolve })
  const postgresReady = new Promise((resolve, reject) => {
    resolvePostgresReady = resolve
    rejectPostgresReady = reject
  })
  const channel = observer.channel(`verify-${Date.now()}-${plot}`)
    .on('system', {}, (payload) => {
      if (payload.extension !== 'postgres_changes') return
      if (payload.status === 'ok') resolvePostgresReady()
      else rejectPostgresReady(new Error(`Postgres Changes subscription failed: ${payload.message}`))
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'buildings', filter: `plot=eq.${plot}` }, (payload) => {
      resolveInsert(payload.new)
    })
  const channelReady = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Realtime subscription timed out')), 15_000)
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(timeout)
        resolve()
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        clearTimeout(timeout)
        reject(new Error(`Realtime subscription failed (${status}): ${describe(error ?? 'no details')}`))
      }
    })
  })
  // A channel join can finish before the replication subscription is ready.
  const subscribed = withTimeout(Promise.all([channelReady, postgresReady]), 15_000, 'Postgres Changes subscription readiness timed out')
  return { subscribed, received }
}

async function withTimeout(promise, milliseconds, message) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function assertDirectWritesBlocked(attacker, reader, target, label) {
  for (const operation of ['update', 'delete']) {
    const query = operation === 'update'
      ? attacker.client.from('buildings').update({ name: `${marker} forbidden`, creator_name: 'Unauthorized' })
      : attacker.client.from('buildings').delete()
    const result = await query.eq('id', target.id).select(columns)
    if (result.error) {
      assert.equal(result.error.code, '42501', `${label} ${operation} must be denied by database permissions, not fail for an unrelated reason: ${describe(result.error)}`)
    } else {
      assert.deepEqual(result.data, [], `${label} ${operation} must affect zero rows`)
    }
    assert.deepEqual(await readBuilding(reader, target.id), target, `${label} must remain unchanged after a direct ${operation}`)
  }
  pass(`Database permissions block direct UPDATE and DELETE of ${label}`)
}

async function assertDemosUnchanged(reader, demos) {
  const current = (await readCity(reader)).filter((building) => building.is_demo)
  assert.deepEqual(current, demos, 'Seed demo buildings must remain unchanged')
}

async function cleanup(reader, demos) {
  const errors = []
  for (const actor of actors) {
    try {
      const owned = requireSuccess(await actor.client.from('buildings').select('id,is_demo').eq('owner_id', actor.userId), 'Find test-owned buildings for cleanup')
      if (owned.length > 0) requireSuccess(await actor.client.rpc('delete_my_building'), `Clean up ${actor.label}`)
      const remaining = requireSuccess(await reader.from('buildings').select('id').eq('owner_id', actor.userId), 'Confirm test building cleanup')
      assert.equal(remaining.length, 0, `${actor.label} must leave no buildings behind`)
    } catch (error) {
      errors.push(describe(error))
    }
  }
  if (demos) {
    try { await assertDemosUnchanged(reader, demos) } catch (error) { errors.push(describe(error)) }
  }
  if (errors.length > 0) throw new Error(`Cleanup failed: ${errors.join('; ')}`)
}

async function main() {
  assert.ok(url && publishableKey, 'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY through the environment')
  const observer = client()
  let demos
  let primaryError
  try {
    const initial = await readCity(observer)
    demos = initial.filter((building) => building.is_demo)
    assert.ok(demos.length > 0, 'Public city must include seeded demo buildings')
    for (const demo of demos) {
      for (const field of columns.split(',')) assert.ok(Object.hasOwn(demo, field), `Demo building must contain ${field}`)
    }
    pass('Unauthenticated public read returns seeded buildings')

    // Sign in sequentially so every created account is recorded for final cleanup.
    const first = await anonymousActor('Verification A')
    const second = await anonymousActor('Verification B')
    assert.notEqual(first.userId, second.userId, 'Contenders must be independent users')
    pass('Two independent real anonymous sessions')

    const occupied = new Set((await readCity(observer)).map((building) => building.plot))
    const available = validPlots.filter((plot) => !occupied.has(plot))
    assert.ok(available.length >= 2, 'Verification requires two empty plots')
    const [racePlot, secondPlot] = available
    const realtime = watchInsert(observer, racePlot)
    await realtime.subscribed

    const contenders = [first, second]
    const results = await Promise.all(contenders.map((actor) => claim(actor, racePlot)))
    const winners = results.map((result, index) => ({ result, actor: contenders[index] })).filter(({ result }) => !result.error)
    assert.equal(winners.length, 1, 'Exactly one simultaneous claim of the same plot must succeed')
    assert.equal(results.filter((result) => result.error).length, 1, 'The other simultaneous claim must be rejected')
    assert.equal(results.find((result) => result.error).error.code, '23505', 'The losing claim must fail because of the uniqueness rule')
    const { actor: owner, result: winningResult } = winners[0]
    const outsider = contenders.find((actor) => actor !== owner)
    const building = rpcBuilding(winningResult.data, 'claim_plot')
    assert.equal(building.plot, racePlot)
    assert.equal(building.owner_id, owner.userId)
    assert.equal(building.is_demo, false)
    const raceRows = (await readCity(observer)).filter((row) => row.plot === racePlot)
    assert.equal(raceRows.length, 1, 'The contested plot must contain exactly one persisted building')
    assert.equal(raceRows[0].id, building.id)
    pass('Atomic concurrent claim: exactly one owner wins the same plot')

    const event = await withTimeout(realtime.received, 15_000, 'Separate public client did not receive the realtime INSERT')
    assert.equal(event.id, building.id, 'Realtime must deliver the actual inserted building')
    assert.equal(event.owner_id, owner.userId)
    pass('Separate public client receives the real realtime INSERT')

    const additionalClaim = await claim(owner, secondPlot)
    assert.ok(additionalClaim.error, 'An existing owner must not claim a second plot')
    assert.equal(additionalClaim.error.code, '23505', 'The second claim must fail because of the ownership uniqueness rule')
    const afterSecondClaim = await readCity(observer)
    assert.equal(afterSecondClaim.filter((row) => row.owner_id === owner.userId).length, 1)
    assert.equal(afterSecondClaim.some((row) => row.plot === secondPlot && row.owner_id === owner.userId), false)
    pass('One-building-per-owner rule rejects a second plot')

    const updatedDesign = { ...design, kind: 'tower', floors: 4, roof: 'flat', decoration: 'solar' }
    const updatedValues = {
      p_name: `${marker} updated`,
      p_prompt: 'A four-floor tower with solar panels.',
      p_design: updatedDesign,
      p_creator_name: 'Verification owner updated',
    }
    const update = requireSuccess(await owner.client.rpc('update_my_building', updatedValues), 'Update own building')
    assert.equal(rpcBuilding(update, 'update_my_building').id, building.id)
    const updated = await readBuilding(observer, building.id)
    assert.equal(updated.name, updatedValues.p_name)
    assert.equal(updated.prompt, updatedValues.p_prompt)
    assert.equal(updated.creator_name, updatedValues.p_creator_name)
    assert.deepEqual(updated.design, updatedDesign)
    assert.equal(updated.owner_id, owner.userId)
    assert.equal(updated.plot, racePlot)
    pass('Owner RPC persists building edits')

    await assertDirectWritesBlocked(outsider, observer, updated, 'another user’s building')
    await assertDirectWritesBlocked(owner, observer, demos[0], 'a seed demo building')

    requireSuccess(await owner.client.rpc('delete_my_building'), 'Delete own building')
    assert.equal(await readBuilding(observer, building.id), null, 'Delete RPC must remove the owner’s building')
    await assertDemosUnchanged(observer, demos)
    pass('Owner delete removes the test building and preserves all demos')
  } catch (error) {
    primaryError = error
  } finally {
    try { await cleanup(observer, demos) } catch (error) {
      if (primaryError) console.error(`FAIL ${describe(error)}`)
      else primaryError = error
    }
    await Promise.allSettled(clients.map((instance) => instance.removeAllChannels()))
  }
  if (primaryError) throw primaryError
  console.log(`Backend verification complete: ${checks.length} checks passed; no test buildings remain.`)
}

main().catch((error) => {
  console.error(`FAIL ${describe(error)}`)
  process.exitCode = 1
})
