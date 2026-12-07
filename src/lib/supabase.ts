import { createClient } from '@supabase/supabase-js'

// These two values are PUBLIC by design (they end up in the built JavaScript).
// What protects the data is Row Level Security in the database, not hiding the key.
// NEVER put the service_role / secret key in the frontend.
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const supabase = url && key ? createClient(url, key) : null
export const bookingEnabled = supabase !== null
