const configuredBase = import.meta.env.VITE_API_BASE?.trim().replace(/\/+$/, '')

export const API_BASE = configuredBase || '/api'

export default API_BASE
