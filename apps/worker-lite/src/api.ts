export const api = import.meta.env.VITE_API_URL ?? 'http://localhost:4000'
export async function request<T>(path: string, token = '', data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(api + '/api/v1' + path, {
    signal, method: data === undefined ? 'GET' : 'POST',
    headers: {...(token ? {Authorization:'Bearer '+token} : {}), ...(data === undefined ? {} : {'Content-Type':'application/json'})},
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message ?? 'Request failed (' + response.status + ')')
  return result as T
}
export const languages = {en:'English',hi:'हिन्दी',mr:'मराठी',ta:'தமிழ்'} as const
export type Language = keyof typeof languages
