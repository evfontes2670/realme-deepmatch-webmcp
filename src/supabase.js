 import { createClient } from "@supabase/supabase-js"

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no arquivo .env"
  )
}

export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
)

export async function getAccessToken() {
  const { data, error } = await supabase.auth.getSession()

  if (error) {
    throw new Error(
      "Não foi possível recuperar a sessão atual."
    )
  }

  return data.session?.access_token ?? null
}

function normalizeFunctionError(status, data) {
  if (status === 401) {
    return "Sua sessão expirou. Entre novamente."
  }

  if (status === 403) {
    return (
      data?.error ||
      data?.message ||
      "Você não possui permissão para esta ação."
    )
  }

  if (status === 404) {
    return (
      data?.error ||
      data?.message ||
      "Recurso não encontrado."
    )
  }

  if (status === 409) {
    return (
      data?.error ||
      data?.message ||
      "Esta ação não pode ser concluída no estado atual."
    )
  }

  if (status === 429) {
    return (
      data?.mensagem ||
      data?.error ||
      "Limite temporário atingido."
    )
  }

  return (
    data?.error ||
    data?.message ||
    `Erro HTTP ${status}`
  )
}

export async function callEdgeFunction(
  name,
  body = {},
  options = {}
) {
  const token = await getAccessToken()

  if (!token) {
    const error = new Error(
      "Sua sessão expirou. Entre novamente."
    )

    error.status = 401
    throw error
  }

  const controller = new AbortController()

  const timeoutMs =
    Number(options.timeoutMs || 30000)

  const timeoutId = setTimeout(() => {
    controller.abort()
  }, timeoutMs)

  const method = options.method || "POST"

  try {
    const response = await fetch(
      `${supabaseUrl}/functions/v1/${name}`,
      {
        method,
        headers: {
          apikey: supabasePublishableKey,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...(options.headers || {}),
        },

        body:
          method === "GET"
            ? undefined
            : JSON.stringify(body),

        signal: controller.signal,
      }
    )

    const text = await response.text()

    let data = null

    try {
      data = text
        ? JSON.parse(text)
        : null
    } catch {
      data = {
        raw: text,
      }
    }

    if (!response.ok) {
      const message =
        normalizeFunctionError(
          response.status,
          data
        )

      const error = new Error(message)

      error.status = response.status
      error.data = data

      throw error
    }

    return data
  } catch (error) {

    if (error?.name === "AbortError") {
      const timeoutError = new Error(
        "A solicitação demorou mais de 30 segundos e foi interrompida. Tente novamente."
      )

      timeoutError.status = 408

      timeoutError.data = {
        error:
          "Tempo limite da solicitação excedido",
      }

      throw timeoutError
    }

    if (error instanceof TypeError) {
      const networkError = new Error(
        "Não foi possível conectar ao servidor. Verifique sua conexão ou o CORS da Edge Function."
      )

      networkError.status = 0

      networkError.data = {
        error: error.message,
      }

      throw networkError
    }

    throw error

  } finally {
    clearTimeout(timeoutId)
  }
}