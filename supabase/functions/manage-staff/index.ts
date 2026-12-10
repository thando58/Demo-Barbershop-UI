import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })
const env = (name: string) => Deno.env.get(name) ?? ''

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

  const url = env('SUPABASE_URL')
  const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
  const authorization = request.headers.get('authorization') ?? ''
  const accessToken = authorization.replace(/^Bearer\s+/i, '')
  if (!url || !serviceKey || !accessToken) return json({ error: 'Staff authorization required.' }, 401)

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: authenticated, error: authError } = await admin.auth.getUser(accessToken)
  if (authError || !authenticated.user) return json({ error: 'Your session is invalid. Sign in again.' }, 401)
  const { data: role, error: roleError } = await admin.from('staff_roles')
    .select('role').eq('user_id', authenticated.user.id).maybeSingle()
  if (roleError) {
    console.error('Unable to verify staff role', roleError)
    return json({ error: 'Unable to verify manager permission.' }, 500)
  }
  if (role?.role !== 'manager') return json({ error: 'Manager access required.' }, 403)

  let payload: Record<string, unknown>
  try { payload = await request.json() }
  catch { return json({ error: 'Invalid request body.' }, 400) }

  if (payload.action === 'deactivate') {
    const barberId = typeof payload.barberId === 'string' ? payload.barberId : ''
    if (!barberId) return json({ error: 'Barber id is required.' }, 400)
    const { data: staff, error: staffError } = await admin.from('staff_roles')
      .select('user_id').eq('barber_id', barberId).eq('role', 'barber').maybeSingle()
    if (staffError) return json({ error: 'Unable to find barber login.' }, 500)
    const { error: deactivateError } = await admin.from('barbers').update({ active: false }).eq('id', barberId)
    if (deactivateError) return json({ error: deactivateError.message }, 400)
    if (staff?.user_id) {
      const { error: roleDeleteError } = await admin.from('staff_roles').delete().eq('user_id', staff.user_id)
      if (roleDeleteError) return json({ error: 'Barber profile deactivated but login removal failed.' }, 500)
      const { error: userDeleteError } = await admin.auth.admin.deleteUser(staff.user_id)
      if (userDeleteError) return json({ error: 'Barber profile deactivated but login removal failed.' }, 500)
    }
    return json({ ok: true })
  }

  if (payload.action !== 'create') return json({ error: 'Unknown staff action.' }, 400)
  const name = typeof payload.name === 'string' ? payload.name.trim() : ''
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
  const specialty = typeof payload.specialty === 'string' ? payload.specialty.trim() : ''
  const password = typeof payload.temporaryPassword === 'string' ? payload.temporaryPassword : ''
  const commissionPercent = Number(payload.commissionPercent)
  if (name.length < 2 || name.length > 80) return json({ error: 'Name must be between 2 and 80 characters.' }, 400)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400)
  if (password.length < 10) return json({ error: 'Temporary password must be at least 10 characters.' }, 400)
  if (!Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) {
    return json({ error: 'Commission must be between 0 and 100 percent.' }, 400)
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: name },
  })
  if (createError || !created.user) return json({ error: createError?.message ?? 'Could not create login.' }, 400)
  const userId = created.user.id
  let barberId = ''
  const specialties = specialty ? specialty.split(',').map(value => value.trim()).filter(Boolean) : []

  const cleanup = async () => {
    if (barberId) {
      await admin.from('staff_roles').delete().eq('user_id', userId)
      await admin.from('barbers').delete().eq('id', barberId)
    }
    await admin.auth.admin.deleteUser(userId)
  }

  const { data: barber, error: barberError } = await admin.from('barbers')
    .insert({ name, specialties, commission_percent: commissionPercent })
    .select('id').single()
  if (barberError || !barber) {
    await cleanup()
    return json({ error: barberError?.message ?? 'Could not create barber profile.' }, 400)
  }
  barberId = barber.id

  const { error: roleInsertError } = await admin.from('staff_roles')
    .insert({ user_id: userId, role: 'barber', barber_id: barberId })
  if (roleInsertError) {
    await cleanup()
    return json({ error: roleInsertError.message }, 400)
  }

  const { data: services, error: serviceError } = await admin.from('services').select('id').eq('active', true)
  if (serviceError) {
    await cleanup()
    return json({ error: serviceError.message }, 500)
  }
  if (services?.length) {
    const { error: assignmentError } = await admin.from('barber_services')
      .insert(services.map(service => ({ barber_id: barberId, service_id: service.id })))
    if (assignmentError) {
      await cleanup()
      return json({ error: assignmentError.message }, 500)
    }
  }

  const { error: hoursError } = await admin.from('working_hours').insert(
    Array.from({ length: 7 }, (_, weekday) => ({
      barber_id: barberId, weekday, start_time: '09:00', end_time: '21:00',
    })),
  )
  if (hoursError) {
    await cleanup()
    return json({ error: hoursError.message }, 500)
  }
  return json({ ok: true, barberId })
})
