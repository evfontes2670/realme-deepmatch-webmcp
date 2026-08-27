     import React, { useEffect, useMemo, useState } from "react"
 import { createRoot } from "react-dom/client"
 import { supabase, callEdgeFunction } from "./supabase"
 import "./styles.css"

// ============================================================
// REAL ME • DEEPMATCH — WEBMCP CHALLENGE
// Integração WebMCP: descoberta + consentimento + DeepMatch real
// ============================================================

async function registerRealMeWebMCPTools() {
  if (!document.modelContext) {
    console.log("[Real Me WebMCP] WebMCP não disponível neste navegador.")
    return
  }

  const json = (data) => JSON.stringify(data)

  try {
    await document.modelContext.registerTool({
      name: "realme_about",
      title: "About Real Me DeepMatch",
      description:
        "Explain what Real Me DeepMatch is and how it helps people find human connections based on similar life experiences.",
      inputSchema: {
        type: "object",
        properties: {},
      },
      annotations: {
        readOnlyHint: true,
      },
      execute: async () =>
        json({
          success: true,
          name: "Real Me • DeepMatch",
          description:
            "Real Me is a human connection platform designed to help people find others who have lived through similar experiences.",
          purpose:
            "Artificial intelligence helps understand context and identify compatible experiences, while the final goal remains human-to-human connection.",
          principles: [
            "Human connection first",
            "Privacy",
            "Consent",
            "No popularity-based matching",
            "AI as a bridge between people",
          ],
        }),
    })

    await document.modelContext.registerTool({
      name: "realme_start_experience",
      title: "Prepare a Real Me experience",
      description:
        "Prepare a personal experience for DeepMatch without saving, publishing, or starting matching. Use this before asking the user for explicit consent.",
      inputSchema: {
        type: "object",
        properties: {
          experience: {
            type: "string",
            description:
              "What the person is currently experiencing or would like to talk about.",
          },
        },
        required: ["experience"],
      },
      annotations: {
        readOnlyHint: true,
      },
      execute: async ({ experience }) => {
        const text = String(experience || "").trim()

        if (!text) {
          return json({
            success: false,
            message: "Please provide an experience before continuing.",
          })
        }

        return json({
          success: true,
          experience: text,
          saved: false,
          matching_started: false,
          requires_consent: true,
          next_step:
            "Ask the user for explicit consent. Only after the user clearly agrees should realme_create_deepmatch be called.",
        })
      },
    })

    await document.modelContext.registerTool({
      name: "realme_create_deepmatch",
      title: "Create a consented Real Me DeepMatch",
      description:
        "After explicit user consent, save the experience in Real Me and run the real DeepMatch process to look for compatible human experiences. Requires an authenticated Real Me user session.",
      inputSchema: {
        type: "object",
        properties: {
          experience: {
            type: "string",
            description: "The experience the user explicitly agreed to submit.",
          },
          consent: {
            type: "boolean",
            description:
              "Must be true only after the user explicitly consents to submitting the experience and starting DeepMatch.",
          },
          nickname: {
            type: "string",
            description:
              "Optional nickname. The experience remains anonymous by default.",
          },
          experience_phase: {
            type: "string",
            enum: [
              "estou_passando_agora",
              "ja_passei_por_isso",
              "estou_recomecando",
              "conquista",
              "quero_compartilhar_aprendizado"
            ],
            description: "Stage of the experience.",
          },
          connection_intent: {
            type: "string",
            enum: [
              "so_quero_desabafar",
              "quero_alguem_vivendo_parecido",
              "quero_falar_com_quem_ja_passou",
              "quero_ouvir_outra_perspectiva",
              "quero_comemorar_com_alguem",
              "quero_ajudar_alguem"
            ],
            description: "What kind of human connection the user wants.",
          },
        },
        required: ["experience", "consent"],
      },
      annotations: {
        readOnlyHint: false,
      },
      execute: async ({
        experience,
        consent,
        nickname = "",
        experience_phase = "estou_passando_agora",
        connection_intent = "quero_alguem_vivendo_parecido",
      }) => {
        const relato = String(experience || "").trim()

        if (!relato) {
          return json({
            success: false,
            error: "An experience is required.",
          })
        }

        if (consent !== true) {
          return json({
            success: false,
            requires_consent: true,
            saved: false,
            matching_started: false,
            error:
              "Explicit consent is required before Real Me can save the experience or start DeepMatch.",
          })
        }

        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession()

        if (sessionError || !session?.user) {
          return json({
            success: false,
            requires_login: true,
            saved: false,
            matching_started: false,
            error:
              "The user must be signed in to Real Me before submitting an experience to DeepMatch.",
          })
        }

        let created = null

        try {
          created = await callEdgeFunction("criar-relato", {
            relato,
            apelido: String(nickname || "").trim(),
            anonimo: true,
            consentimento: true,
            fase_experiencia: experience_phase,
            intencoes_conexao: [connection_intent],
            disponibilidade_ouvir:
              connection_intent === "quero_ajudar_alguem",
            publicar_mural: false,
          })

          if (!created?.id) {
            throw new Error("Real Me did not return a valid experience id.")
          }

          try {
            const processed = await callEdgeFunction("processar-deepmatch", {
              id: created.id,
            })

            return json({
              success: true,
              saved: true,
              matching_started: true,
              matching_completed: true,
              relato_id: created.id,
              found: processed?.found === true,
              result: processed,
              message:
                processed?.found === true
                  ? "Real Me found a DeepMatch."
                  : processed?.mensagem ||
                    "The experience was saved, but no compatible DeepMatch was found yet.",
              next_step:
                processed?.found === true
                  ? "Present the match result without exposing private information and let the user decide whether to continue inside Real Me."
                  : "Tell the user that the experience was saved and no compatible DeepMatch was found at this time.",
            })
          } catch (matchingError) {
            const status = Number(matchingError?.status || 0)
            const retryable =
              status === 429 ||
              status === 408 ||
              status === 500 ||
              status === 502 ||
              status === 503 ||
              status === 504

            console.error(
              "[Real Me WebMCP] Matching error after saving experience:",
              matchingError
            )

            return json({
              success: true,
              saved: true,
              matching_started: true,
              matching_completed: false,
              found: false,
              relato_id: created.id,
              retryable,
              backend_status: status || null,
              matching_error:
                matchingError?.data?.error ||
                matchingError?.message ||
                "DeepMatch could not be completed right now.",
              message:
                status === 429
                  ? "Your experience was saved successfully. DeepMatch is temporarily busy because the matching service reached a usage limit. No new submission is needed."
                  : "Your experience was saved successfully, but DeepMatch could not be completed right now. No new submission is needed.",
              next_step:
                retryable
                  ? "Do not submit the experience again. Retry matching later using the saved relato_id."
                  : "Keep the saved experience and review the matching service before retrying.",
            })
          }
        } catch (saveError) {
          console.error("[Real Me WebMCP] Experience save error:", saveError)

          return json({
            success: false,
            saved: false,
            matching_started: false,
            matching_completed: false,
            error:
              saveError?.data?.error ||
              saveError?.message ||
              "Real Me could not save the experience.",
          })
        }
      },
    })

    console.log(
      "[Real Me WebMCP] 3 ferramentas registradas:",
      "realme_about, realme_start_experience, realme_create_deepmatch"
    )
  } catch (error) {
    console.error("[Real Me WebMCP] Erro ao registrar ferramentas:", error)
  }
}

registerRealMeWebMCPTools()

 
 const routes = {
   landing: "/",
   login: "/login",
   cadastro: "/cadastro",
   esqueciSenha: "/esqueci-senha",
   redefinirSenha: "/redefinir-senha",
   home: "/home",
   relato: "/novo-relato",
   matches: "/meus-matches",
   ia: "/ia",
   biblioteca: "/biblioteca",
   profissionais: "/profissionais",
   profissional: "/profissional",
   perfil: "/meu-perfil",
   cadastroProfissional: "/cadastro-profissional",
   painelProfissional: "/painel-profissional",
   atendimentos: "/meus-atendimentos",
   financeiroUsuario: "/meu-financeiro",
   chat: "/chat",
   planos: "/planos",
   admin: "/admin",
   privacidade: "/privacidade",
   termos: "/termos",
   seguranca: "/seguranca",
   diretrizes: "/diretrizes",
   denunciar: "/denunciar",
   contato: "/fale-conosco",
   sobreIA: "/sobre-a-ia",
   meusDados: "/meus-dados",
 }

 const LEGAL_VERSION = "2026-08-20"
 const CONTACT_EMAIL = "contatorealmedeepmatch@gmail.com"
 const publicInfoRoutes = [
   routes.privacidade,
   routes.termos,
   routes.seguranca,
   routes.diretrizes,
   routes.denunciar,
   routes.contato,
   routes.sobreIA,
   routes.meusDados,
 ]
 
 
 function cleanDbText(value) {
   if (value == null) return ""
   const text = String(value).trim()
   if (!text) return ""
   const normalized = text.toLowerCase()
   if (["null", "nulo", "none", "undefined", "nil", "n/a", "na"].includes(normalized)) {
     return ""
   }
   return text
 }
 
 function joinClean(values, separator = " • ") {
   return values
     .map(cleanDbText)
     .filter(Boolean)
     .join(separator)
 }
 
 function normalizePath(pathname) {
   if (!pathname || pathname === "/") return routes.landing
   const clean = pathname.replace(/\/+$/, "")
   return clean || routes.landing
 }
 
 function navigate(path) {
   window.history.pushState({}, "", path)
   window.dispatchEvent(new PopStateEvent("popstate"))
   window.scrollTo({ top: 0, behavior: "smooth" })
 }
 
 function useLocation() {
   const [location, setLocation] = useState(() => ({
     path: normalizePath(window.location.pathname),
     search: window.location.search,
   }))
 
   useEffect(() => {
     const onPop = () =>
       setLocation({
         path: normalizePath(window.location.pathname),
         search: window.location.search,
       })
 
     window.addEventListener("popstate", onPop)
     return () => window.removeEventListener("popstate", onPop)
   }, [])
 
   return location
 }
 
 function useSession() {
   const [session, setSession] = useState(null)
   const [loading, setLoading] = useState(true)
 
   useEffect(() => {
     let mounted = true
 
     supabase.auth
       .getSession()
       .then(({ data, error }) => {
         if (!mounted) return
         if (error) console.error("Erro ao restaurar sessão:", error)
         setSession(data?.session ?? null)
       })
       .finally(() => {
         if (mounted) setLoading(false)
       })
 
     const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
       if (!mounted) return
       setSession(nextSession)
       setLoading(false)
     })
 
     return () => {
       mounted = false
       data?.subscription?.unsubscribe()
     }
   }, [])
 
   return { session, loading }
 }
 
 class PageErrorBoundary extends React.Component {
   constructor(props) {
     super(props)
     this.state = { error: null }
   }
 
   static getDerivedStateFromError(error) {
     return { error }
   }
 
   componentDidCatch(error, info) {
     console.error("Erro ao renderizar página:", error, info)
   }
 
   componentDidUpdate(prevProps) {
     if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
       this.setState({ error: null })
     }
   }
 
   render() {
     if (this.state.error) {
       return (
         <section className="panel">
           <div className="eyebrow">REAL ME</div>
           <h1>Não foi possível abrir esta página</h1>
           <p className="muted">
             O restante do aplicativo continua disponível. Volte ao início e tente novamente.
           </p>
           <div className="notice">
             {this.state.error?.message || "Erro inesperado de interface."}
           </div>
           <button className="primary" onClick={() => navigate(routes.home)}>
             Voltar ao início
           </button>
         </section>
       )
     }
 
     return this.props.children
   }
 }
 
 function useAccessProfile(session) {
   const [access, setAccess] = useState({
     loading: Boolean(session),
     isUser: true,
     isProfessional: false,
     isAdmin: false,
     tipoConta: "usuario",
     professionalApproved: false,
     isActive: true,
   })
 
   useEffect(() => {
     let active = true
 
     async function loadAccess() {
       if (!session?.user?.id) {
         if (active) {
           setAccess({
             loading: false,
             isUser: true,
             isProfessional: false,
             isAdmin: false,
             tipoConta: "usuario",
             professionalApproved: false,
             isActive: true,
           })
         }
         return
       }
 
       try {
         const userId = session.user.id
 
         const [
           { data: profile, error: profileError },
           { data: professional, error: professionalError },
         ] = await Promise.all([
           supabase
             .from("profiles")
             .select("id, tipo_conta, ativo")
             .eq("id", userId)
             .maybeSingle(),
 
           supabase
             .from("professional_profiles")
             .select("id, aprovado, status_verificacao")
             .eq("id", userId)
             .maybeSingle(),
         ])
 
         if (!active) return
 
         const tipoConta =
           !profileError
             ? cleanDbText(profile?.tipo_conta).toLowerCase() || "usuario"
             : "usuario"
 
         const professionalApproved =
           !professionalError &&
           Boolean(professional?.id) &&
           professional?.aprovado === true &&
           cleanDbText(professional?.status_verificacao).toLowerCase() === "aprovado"
 
         const isActive =
           profile?.ativo !== false
 
         // O papel principal da conta vem de profiles.tipo_conta.
         // Um cadastro profissional existente NÃO transforma sozinho
         // uma conta de usuário em profissional.
         const isAdmin = tipoConta === "admin"
         const isProfessional =
           tipoConta === "profissional" && professionalApproved
         const isUser =
           !isAdmin && !isProfessional
 
         setAccess({
           loading: false,
           isUser,
           isProfessional,
           isAdmin,
           tipoConta,
           professionalApproved,
           isActive,
         })
       } catch (error) {
         console.error("Erro ao verificar permissões:", error)
 
         if (!active) return
 
         setAccess({
           loading: false,
           isUser: true,
           isProfessional: false,
           isAdmin: false,
           tipoConta: "usuario",
           professionalApproved: false,
           isActive: true,
         })
       }
     }
 
     void loadAccess()
 
     return () => {
       active = false
     }
   }, [session?.user?.id])
 
   return access
 }
 
 function useAccountStatus(session) {
   const [state, setState] = useState({
     loading: Boolean(session),
     restriction: null,
     actions: [],
     unreadActions: 0,
     error: "",
   })
 
   async function refresh() {
     if (!session?.user?.id) {
       setState({
         loading: false,
         restriction: null,
         actions: [],
         unreadActions: 0,
         error: "",
       })
       return
     }
 
     try {
       const data = await callEdgeFunction(
         "obter-status-conta",
         {}
       )
 
       setState({
         loading: false,
         restriction: data?.restriction || null,
         actions: Array.isArray(data?.actions)
           ? data.actions
           : [],
         unreadActions:
           Number(data?.unread_actions || 0),
         error: "",
       })
     } catch (error) {
       console.error(
         "Erro ao verificar status da conta:",
         error
       )
 
       setState((current) => ({
         ...current,
         loading: false,
         error:
           error?.data?.error ||
           error?.message ||
           "Não foi possível verificar o status da conta.",
       }))
     }
   }
 
   useEffect(() => {
     void refresh()
 
     if (!session?.user?.id) return
 
     const timer = setInterval(() => {
       void refresh()
     }, 30000)
 
     return () => clearInterval(timer)
   }, [session?.user?.id])
 
   return {
     ...state,
     refresh,
   }
 }
 
 function SuspendedAccount({ session, restriction }) {
   function formatDate(value) {
     if (!value) return ""
 
     const date = new Date(value)
 
     if (Number.isNaN(date.getTime())) {
       return ""
     }
 
     return date.toLocaleString("pt-BR", {
       dateStyle: "short",
       timeStyle: "short",
     })
   }
 
   return (
     <section className="auth-wrap">
       <div className="auth-card">
         <div className="eyebrow">REAL ME</div>
         <h1>Conta temporariamente suspensa</h1>
 
         <p>
           O acesso às áreas privadas do Real Me está
           temporariamente suspenso.
         </p>
 
         {cleanDbText(restriction?.motivo_atual) && (
           <div className="notice">
             <strong>Motivo:</strong>{" "}
             {cleanDbText(restriction.motivo_atual)}
           </div>
         )}
 
         {restriction?.conta_suspensa_ate && (
           <p className="muted">
             Previsão de liberação:{" "}
             {formatDate(
               restriction.conta_suspensa_ate
             )}
           </p>
         )}
 
         <p className="muted">
           Conta: {session?.user?.email || ""}
         </p>
 
         <button
           className="ghost"
           onClick={async () => {
             await supabase.auth.signOut()
             window.location.replace(routes.landing)
           }}
         >
           Sair
         </button>
       </div>
     </section>
   )
 }
 
 function NotificationBell({ session, accountStatus }) {
   const [open, setOpen] = useState(false)
   const [items, setItems] = useState([])
   const [loading, setLoading] = useState(false)
   const [isMobile, setIsMobile] = useState(() =>
     typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches
   )

   useEffect(() => {
     if (typeof window === "undefined") return

     const media = window.matchMedia("(max-width: 768px)")
     const update = () => setIsMobile(media.matches)
     update()
     media.addEventListener?.("change", update)

     return () => media.removeEventListener?.("change", update)
   }, [])
 
   const userId = session?.user?.id
   const storageKey = userId ? `realme_notifications_seen_${userId}` : ""
 
   function getSeen() {
     if (!storageKey) return {}
     try {
       return JSON.parse(localStorage.getItem(storageKey) || "{}")
     } catch {
       return {}
     }
   }
 
   async function carregarNotificacoes() {
     if (!userId) return
 
     try {
       setLoading(true)
 
       const notifications = []
 
       // Avisos administrativos da própria conta.
       ;(accountStatus?.actions || []).forEach((action) => {
         if (!action?.id) return
 
         const labels = {
           advertencia: "Advertência administrativa",
           restringir_chat: "Chat temporariamente restrito",
           suspender_conta: "Conta suspensa",
           remover_restricao_chat: "Restrição de chat removida",
           reativar_conta: "Conta reativada",
           normalizar_conta: "Conta normalizada",
         }
 
         notifications.push({
           id: `admin-action-${action.id}`,
           actionId: action.id,
           title:
             labels[action.acao] ||
             "Atualização administrativa",
           text:
             cleanDbText(action.motivo) ||
             "Há uma atualização administrativa em sua conta.",
           date:
             action.created_at ||
             action.inicio_em,
           route: routes.perfil,
           serverUnread:
             !action.lida_em,
         })
       })
 
       const { data: requests, error: requestsError } = await supabase
         .from("service_requests")
         .select(`
           id,
           status,
           profissional_id,
           resposta_profissional,
           created_at,
           aceito_em,
           concluido_em
         `)
         .eq("usuario_id", userId)
         .order("created_at", { ascending: false })
         .limit(20)
 
       if (!requestsError && Array.isArray(requests)) {
         requests.forEach((request) => {
           if (["aceita", "confirmada"].includes(request.status)) {
             notifications.push({
               id: `service-accepted-${request.id}`,
               title: "Profissional aceitou seu atendimento",
               text:
                 cleanDbText(request.resposta_profissional) ||
                 "Sua solicitação de atendimento foi aceita.",
               date: request.aceito_em || request.created_at,
               route: routes.atendimentos,
             })
           }
 
           if (request.status === "em_atendimento") {
             notifications.push({
               id: `service-progress-${request.id}`,
               title: "Atendimento em andamento",
               text: "Seu atendimento profissional está em andamento.",
               date: request.aceito_em || request.created_at,
               route: routes.atendimentos,
             })
           }
 
           if (request.status === "concluida") {
             notifications.push({
               id: `service-finished-${request.id}`,
               title: "Atendimento concluído",
               text: "Seu atendimento foi concluído. Você já pode avaliar o profissional.",
               date: request.concluido_em || request.created_at,
               route: routes.atendimentos,
             })
           }
         })
       }
 
       // Solicitações recebidas pelo profissional.
       const {
         data: professionalRequests,
         error: professionalRequestsError,
       } = await supabase
         .from("service_requests")
         .select(`
           id,
           status,
           modalidade,
           created_at
         `)
         .eq("profissional_id", userId)
         .order("created_at", { ascending: false })
         .limit(20)
 
       if (
         !professionalRequestsError &&
         Array.isArray(professionalRequests)
       ) {
         professionalRequests.forEach((request) => {
           if (request.status === "pendente") {
             notifications.push({
               id: `professional-request-${request.id}`,
               title: "Nova solicitação de atendimento",
               text:
                 request.modalidade
                   ? `Você recebeu uma solicitação de atendimento ${request.modalidade}.`
                   : "Você recebeu uma nova solicitação de atendimento.",
               date: request.created_at,
               route: routes.painelProfissional,
             })
           }
         })
       }
 
       // Mensagens não lidas do Chat Seguro.
       const {
         data: myThreads,
         error: myThreadsError,
       } = await supabase
         .from("chat_threads")
         .select("id, service_request_id")
         .or(
           `usuario_id.eq.${userId},profissional_id.eq.${userId}`
         )
         .limit(100)
 
       if (
         !myThreadsError &&
         Array.isArray(myThreads) &&
         myThreads.length > 0
       ) {
         const threadIds =
           myThreads.map((item) => item.id)
 
         const {
           data: unreadMessages,
           error: unreadMessagesError,
         } = await supabase
           .from("chat_messages")
           .select(`
             id,
             thread_id,
             remetente_id,
             conteudo,
             created_at,
             lida_em
           `)
           .in("thread_id", threadIds)
           .neq("remetente_id", userId)
           .is("lida_em", null)
           .order("created_at", { ascending: false })
           .limit(30)
 
         if (
           !unreadMessagesError &&
           Array.isArray(unreadMessages)
         ) {
           const threadMap = new Map(
             myThreads.map((thread) => [
               thread.id,
               thread,
             ])
           )
 
           unreadMessages.forEach((message) => {
             const thread =
               threadMap.get(message.thread_id)
 
             if (!thread?.service_request_id) return
 
             notifications.push({
               id: `chat-message-${message.id}`,
               title: "Nova mensagem no Chat Seguro",
               text:
                 cleanDbText(message.conteudo).slice(0, 90) ||
                 "Você recebeu uma nova mensagem.",
               date: message.created_at,
               route:
                 `${routes.chat}?service_request_id=${encodeURIComponent(
                   thread.service_request_id
                 )}`,
             })
           })
         }
       }
 
       const { data: matches, error: matchesError } = await supabase
         .from("matches")
         .select(`
           id,
           created_at,
           compatibilidade,
           status,
           aceite_1,
           aceite_2,
           usuario_1_id,
           usuario_2_id
         `)
         .or(`usuario_1_id.eq.${userId},usuario_2_id.eq.${userId}`)
         .order("created_at", { ascending: false })
         .limit(20)
 
       if (!matchesError && Array.isArray(matches)) {
         matches.forEach((match) => {
           const meuLado =
             match.usuario_1_id === userId
               ? 1
               : match.usuario_2_id === userId
               ? 2
               : null
 
           const meuAceite =
             meuLado === 1 ? match.aceite_1 : meuLado === 2 ? match.aceite_2 : false
 
           const outroAceite =
             meuLado === 1 ? match.aceite_2 : meuLado === 2 ? match.aceite_1 : false
 
           if (!meuAceite) {
             notifications.push({
               id: `match-found-${match.id}`,
               title: "Novo DeepMatch encontrado",
               text: match.compatibilidade
                 ? `Compatibilidade de ${match.compatibilidade}%. Veja os detalhes e decida se deseja se conectar.`
                 : "Encontramos uma experiência semelhante à sua.",
               date: match.created_at,
               route: routes.matches,
             })
           } else if (meuAceite && outroAceite) {
             notifications.push({
               id: `match-connected-${match.id}`,
               title: "DeepMatch conectado",
               text: "Os dois lados aceitaram. Sua conexão foi liberada.",
               date: match.created_at,
               route: routes.matches,
             })
           } else if (meuAceite && !outroAceite) {
             notifications.push({
               id: `match-waiting-${match.id}`,
               title: "Aguardando o outro DeepMatch",
               text: "Seu aceite foi registrado. Agora falta a decisão da outra pessoa.",
               date: match.created_at,
               route: routes.matches,
             })
           }
         })
       }
 
       notifications.sort((a, b) => {
         const da = new Date(a.date || 0).getTime()
         const db = new Date(b.date || 0).getTime()
         return db - da
       })
 
       setItems(notifications.slice(0, 20))
     } catch (error) {
       console.error("Erro ao carregar notificações:", error)
     } finally {
       setLoading(false)
     }
   }
 
   useEffect(() => {
     void carregarNotificacoes()
 
     const timer = setInterval(() => {
       void carregarNotificacoes()
     }, 60000)
 
     return () => clearInterval(timer)
   }, [userId])
 
   const seen = getSeen()
   const unreadCount = items.filter(
     (item) =>
       item.serverUnread === true ||
       !seen[item.id]
   ).length
 
   async function markAllSeen() {
     if (!storageKey) return
 
     const nextSeen = getSeen()
 
     items.forEach((item) => {
       nextSeen[item.id] = true
     })
 
     localStorage.setItem(
       storageKey,
       JSON.stringify(nextSeen)
     )
 
     const unreadActions =
       items.filter(
         (item) =>
           item.actionId &&
           item.serverUnread === true
       )
 
     for (const item of unreadActions) {
       try {
         await callEdgeFunction(
           "marcar-acao-conta-lida",
           {
             action_id: item.actionId,
           }
         )
       } catch (error) {
         console.error(error)
       }
     }
 
     await accountStatus?.refresh?.()
     setItems((current) => [...current])
   }
 
   async function abrirNotificacao(item) {
     if (storageKey) {
       const nextSeen = getSeen()
       nextSeen[item.id] = true
       localStorage.setItem(
         storageKey,
         JSON.stringify(nextSeen)
       )
     }
 
     if (item.actionId) {
       try {
         await callEdgeFunction(
           "marcar-acao-conta-lida",
           {
             action_id: item.actionId,
           }
         )
 
         await accountStatus?.refresh?.()
       } catch (error) {
         console.error(
           "Não foi possível marcar aviso administrativo como lido:",
           error
         )
       }
     }
 
     setOpen(false)
     navigate(item.route)
   }
 
   function formatNotificationDate(value) {
     if (!value) return ""
     const date = new Date(value)
     if (Number.isNaN(date.getTime())) return ""
     return date.toLocaleString("pt-BR", {
       dateStyle: "short",
       timeStyle: "short",
     })
   }
 
   return (
     <div style={{ position: "relative" }}>
       <button
         className="ghost"
         type="button"
         title="Notificações"
         onClick={() => {
           setOpen((value) => !value)
           void carregarNotificacoes()
         }}
         style={{ position: "relative", minWidth: 42 }}
       >
         🔔
         {unreadCount > 0 && (
           <span
             style={{
               position: "absolute",
               top: -5,
               right: -5,
               minWidth: 19,
               height: 19,
               padding: "0 5px",
               borderRadius: 999,
               background: "#ff5c7a",
               color: "#fff",
               fontSize: 11,
               fontWeight: 800,
               display: "grid",
               placeItems: "center",
             }}
           >
             {unreadCount > 9 ? "9+" : unreadCount}
           </span>
         )}
       </button>
 
       {open && (
         <div
           style={{
             position: isMobile ? "fixed" : "absolute",
             top: isMobile ? 76 : "calc(100% + 10px)",
             left: isMobile ? 12 : "auto",
             right: isMobile ? 12 : 0,
             width: isMobile ? "auto" : "min(390px, 88vw)",
             maxWidth: isMobile ? "calc(100vw - 24px)" : 390,
             maxHeight: isMobile ? "calc(100vh - 92px)" : "70vh",
             overflowY: "auto",
             zIndex: 9999,
             background: "#101b2b",
             border: "1px solid rgba(255,255,255,.14)",
             borderRadius: 16,
             boxShadow: "0 18px 55px rgba(0,0,0,.45)",
             padding: 12,
           }}
         >
           <div
             style={{
               display: "flex",
               alignItems: "center",
               justifyContent: "space-between",
               gap: 10,
               marginBottom: 10,
             }}
           >
             <strong>Notificações</strong>
             {unreadCount > 0 && (
               <button className="link" type="button" onClick={markAllSeen}>
                 Marcar como lidas
               </button>
             )}
           </div>
 
           {loading && items.length === 0 && (
             <div className="notice">Atualizando...</div>
           )}
 
           {!loading && items.length === 0 && (
             <div className="notice">Nenhuma notificação no momento.</div>
           )}
 
           {items.map((item) => {
             const isUnread = !getSeen()[item.id]
 
             return (
               <button
                 type="button"
                 key={item.id}
                 onClick={() => abrirNotificacao(item)}
                 style={{
                   width: "100%",
                   textAlign: "left",
                   display: "block",
                   padding: 12,
                   marginBottom: 8,
                   borderRadius: 12,
                   border: isUnread
                     ? "1px solid rgba(91,220,255,.45)"
                     : "1px solid rgba(255,255,255,.08)",
                   background: isUnread
                     ? "rgba(91,220,255,.09)"
                     : "rgba(255,255,255,.025)",
                   color: "inherit",
                   cursor: "pointer",
                 }}
               >
                 <div style={{ fontWeight: 800, marginBottom: 5 }}>
                   {item.title}
                 </div>
                 <div className="muted" style={{ fontSize: 13 }}>
                   {item.text}
                 </div>
                 <div
                   className="muted"
                   style={{ fontSize: 11, marginTop: 7 }}
                 >
                   {formatNotificationDate(item.date)}
                 </div>
               </button>
             )
           })}
         </div>
       )}
     </div>
   )
 }
 
 function RealMeLogo({ compact = false }) {
   return (
     <img
       src="/realme-logo.png"
       alt="Real Me Deep Match"
       style={{
         width: compact ? 44 : 112,
         height: compact ? 44 : 112,
         objectFit: "contain",
         borderRadius: "50%",
         flexShrink: 0,
       }}
     />
   )
 }
 
 function LegalPage({ eyebrow = "REAL ME", title, intro, children }) {
   return (
     <section className="panel" style={{ maxWidth: 980, margin: "0 auto" }}>
       <div className="eyebrow">{eyebrow}</div>
       <h1>{title}</h1>
       {intro && <p className="muted" style={{ fontSize: "1.02rem", lineHeight: 1.7 }}>{intro}</p>}
       <div style={{ display: "grid", gap: 18, marginTop: 24, lineHeight: 1.72 }}>
         {children}
       </div>
     </section>
   )
 }

 function LegalSection({ title, children }) {
   return (
     <article className="card">
       <h2 style={{ marginTop: 0 }}>{title}</h2>
       <div className="muted" style={{ display: "grid", gap: 10 }}>{children}</div>
     </article>
   )
 }

 function MailButton({ subject, children = "Enviar e-mail" }) {
   const href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject || "Contato Real Me")}`
   return (
     <a href={href} className="primary" style={{ display: "inline-flex", width: "fit-content", textDecoration: "none" }}>
       {children}
     </a>
   )
 }

 function PoliticaPrivacidade() {
   return (
     <LegalPage
       eyebrow="PRIVACIDADE • LGPD"
       title="Política de Privacidade do Real Me • DeepMatch"
       intro={`Versão ${LEGAL_VERSION}. Esta política explica, em linguagem clara, como o Real Me trata dados pessoais para oferecer cadastro, DeepMatch, conversa com IA, recursos de comunidade, segurança, biblioteca, planos e demais funcionalidades da plataforma.`}
     >
       <LegalSection title="1. Quem é o responsável pelo tratamento">
         <p><strong>Responsável/controlador:</strong> Everaldo S. Fontes.</p>
         <p><strong>Canal de contato e privacidade:</strong> {CONTACT_EMAIL}.</p>
         <p>Este canal pode ser usado para dúvidas, solicitações relacionadas à LGPD, correção de dados, revogação de consentimento e pedidos de exclusão quando aplicáveis.</p>
       </LegalSection>

       <LegalSection title="2. Dados que podem ser tratados">
         <p>Podemos tratar dados de cadastro, como nome, e-mail, data de nascimento, CEP e informações de localização derivadas do CEP; dados de autenticação e perfil; relatos enviados voluntariamente; preferências de conexão; resultados e indicadores gerados pelo DeepMatch; mensagens trocadas com a IA; dados de uso, segurança e registros técnicos necessários para proteger a plataforma.</p>
         <p>Quando a pessoa se cadastra como profissional, também podem ser tratados dados profissionais, registro, especialidade, experiência e informações necessárias à verificação. Recursos financeiros podem envolver dados de plano, cobrança, transações e referências de pagamento, processados também por provedores especializados.</p>
         <p>Relatos podem conter, por iniciativa do próprio usuário, informações sensíveis. Recomendamos não inserir dados pessoais desnecessários de terceiros nem informações que não sejam necessárias para o objetivo da conversa ou do DeepMatch.</p>
       </LegalSection>

       <LegalSection title="3. Para que usamos os dados">
         <p>Os dados são usados para criar e proteger contas, personalizar a experiência, analisar relatos, gerar a assinatura de matching, localizar experiências compatíveis, permitir conexões autorizadas, oferecer conversa com IA, manter histórico e segurança, administrar planos, prevenir fraude e abuso, responder solicitações e cumprir obrigações legais.</p>
         <p>Quando o usuário autoriza separadamente pesquisas e indicadores sociais, os dados destinados a essa finalidade devem ser utilizados de forma agregada e/ou anonimizada, conforme a finalidade informada no momento do consentimento.</p>
       </LegalSection>

       <LegalSection title="4. Bases legais e consentimentos">
         <p>O tratamento pode se apoiar, conforme o caso, na execução dos serviços solicitados, no consentimento, no cumprimento de obrigações legais ou regulatórias, na proteção da plataforma e de seus usuários e em outras bases previstas na legislação aplicável.</p>
         <p>O consentimento para pesquisas e indicadores é opcional e separado do aceite dos Termos de Uso. Quando o tratamento depender de consentimento, ele poderá ser revogado, sem afetar tratamentos anteriores realizados de forma válida.</p>
       </LegalSection>

       <LegalSection title="5. DeepMatch, anonimato e decisões automatizadas">
         <p>O DeepMatch usa processamento automatizado para transformar relatos em características estruturadas e comparar experiências. A compatibilidade é uma estimativa tecnológica, não uma garantia de afinidade, segurança, amizade, aconselhamento profissional ou resultado específico.</p>
         <p>A identidade cadastral não é exibida automaticamente aos outros usuários apenas por existir um DeepMatch. A plataforma pode manter internamente a associação entre conta, relato e match para autenticação, prevenção de abuso, segurança e funcionamento do serviço. Por isso, o Real Me não promete anonimato absoluto perante a própria plataforma ou fornecedores técnicos necessários.</p>
         <p>O usuário pode solicitar informações sobre o tratamento automatizado pelo canal de contato indicado nesta política, observados os direitos e limites previstos na legislação.</p>
       </LegalSection>

       <LegalSection title="6. IA e fornecedores de tecnologia">
         <p>Determinadas funcionalidades utilizam provedores externos de infraestrutura e inteligência artificial. Atualmente, recursos de IA e matching podem utilizar a Groq; autenticação, banco e funções de backend utilizam Supabase; hospedagem do frontend pode utilizar Netlify; consulta de CEP pode utilizar ViaCEP; e pagamentos, quando ativados, podem utilizar provedores especializados como Mercado Pago.</p>
         <p>Esses fornecedores recebem somente os dados necessários para executar a funcionalidade correspondente e possuem seus próprios termos e políticas. Provedores e modelos podem mudar por razões técnicas, de disponibilidade, segurança ou desempenho.</p>
       </LegalSection>

       <LegalSection title="7. Compartilhamento e transferências internacionais">
         <p>Não vendemos dados pessoais. O compartilhamento pode ocorrer com fornecedores técnicos indispensáveis ao funcionamento, prevenção de fraude, hospedagem, autenticação, processamento de IA, pagamentos, suporte ou quando houver obrigação legal.</p>
         <p>Alguns fornecedores podem processar informações em outros países. Nesses casos, buscamos utilizar serviços reconhecidos e mecanismos compatíveis com a legislação aplicável de proteção de dados.</p>
       </LegalSection>

       <LegalSection title="8. Mural público e informações compartilhadas">
         <p>Relatos só devem aparecer no mural público quando o próprio usuário optar pela publicação anônima. Antes de publicar, evite nomes, telefones, e-mails, endereços ou outros elementos que possam identificar você ou terceiros.</p>
         <p>Mesmo em conteúdo anônimo, não é possível garantir que uma combinação incomum de fatos nunca permita inferências por terceiros. Compartilhe somente o que considerar apropriado.</p>
       </LegalSection>

       <LegalSection title="9. Segurança e retenção">
         <p>Adotamos medidas técnicas e administrativas compatíveis com a fase e o porte do projeto para reduzir riscos de acesso não autorizado, vazamento, alteração, fraude e abuso. Nenhum sistema conectado à internet pode garantir risco zero.</p>
         <p>Os dados podem ser mantidos enquanto a conta estiver ativa e pelo período necessário para prestar os serviços, proteger usuários, resolver disputas, cumprir obrigações legais, prevenir fraude e manter registros indispensáveis. Pedidos de exclusão serão avaliados conforme a legislação e as obrigações de retenção aplicáveis.</p>
       </LegalSection>

       <LegalSection title="10. Direitos do titular">
         <p>Nos termos da LGPD, o titular pode, conforme aplicável, solicitar confirmação da existência de tratamento, acesso, correção, informações sobre compartilhamentos, revogação de consentimento, oposição, portabilidade quando regulamentada e eliminação de dados tratados com base em consentimento, observadas as exceções legais.</p>
         <p>Para proteger a conta, poderemos solicitar informações adicionais para confirmar a identidade de quem faz o pedido.</p>
         <MailButton subject="Privacidade e LGPD - Real Me">Exercer meus direitos</MailButton>
       </LegalSection>

       <LegalSection title="11. Alterações desta política">
         <p>Esta política poderá ser atualizada para refletir mudanças legais, técnicas ou de funcionalidades. Alterações relevantes poderão ser comunicadas dentro da plataforma ou pelos canais disponíveis.</p>
       </LegalSection>
     </LegalPage>
   )
 }

 function TermosUso() {
   return (
     <LegalPage
       eyebrow="TERMOS DE USO"
       title="Termos de Uso do Real Me • DeepMatch"
       intro={`Versão ${LEGAL_VERSION}. Ao criar uma conta e utilizar a plataforma, você declara ter lido e aceitado estes Termos e a Política de Privacidade.`}
     >
       <LegalSection title="1. Quem pode usar">
         <p>Nesta fase de pré-lançamento, o Real Me é destinado a pessoas com 18 anos ou mais. Ao se cadastrar, o usuário declara que as informações fornecidas são verdadeiras e que mantém suas credenciais em segurança.</p>
       </LegalSection>
       <LegalSection title="2. O que é o Real Me">
         <p>O Real Me é uma plataforma tecnológica de compartilhamento de experiências, reflexão com IA e conexão por similaridade de relatos. O DeepMatch não garante afinidade, amizade, compatibilidade emocional, segurança absoluta ou resultado específico.</p>
       </LegalSection>
       <LegalSection title="3. A IA não substitui profissionais">
         <p>A IA do Real Me é uma ferramenta de apoio à reflexão e organização de ideias. Ela pode errar, omitir informações ou produzir respostas inadequadas. Não oferece diagnóstico, tratamento médico ou psicológico, aconselhamento jurídico, financeiro ou serviço de emergência.</p>
         <p>Em situações que exijam ajuda profissional ou risco imediato, procure profissionais qualificados ou serviços de emergência adequados.</p>
       </LegalSection>
       <LegalSection title="4. Atendimentos profissionais">
         <p>A área de atendimentos profissionais está em preparação e pode permanecer indisponível durante o pré-lançamento. Perfis eventualmente exibidos não significam garantia, recomendação, vínculo empregatício ou endosso irrestrito pelo Real Me.</p>
       </LegalSection>
       <LegalSection title="5. Conduta do usuário">
         <p>É proibido usar a plataforma para assediar, ameaçar, discriminar, perseguir, aplicar golpes, solicitar pagamentos indevidos, divulgar dados pessoais de terceiros, tentar levar usuários para contatos externos de forma abusiva, compartilhar conteúdo ilegal, explorar vulnerabilidades, se passar por outra pessoa ou interferir no funcionamento técnico do serviço.</p>
         <p>As Diretrizes da Comunidade fazem parte destes Termos.</p>
       </LegalSection>
       <LegalSection title="6. Conteúdo enviado pelo usuário">
         <p>O usuário continua responsável pelo conteúdo que envia. Ao utilizar funcionalidades que dependem de processamento, concede ao Real Me autorização limitada para armazenar, processar, analisar, moderar e exibir o conteúdo conforme necessário para prestar o serviço e conforme suas escolhas de privacidade.</p>
       </LegalSection>
       <LegalSection title="7. Privacidade e apresentação anônima">
         <p>Determinadas áreas podem ocultar a identidade perante outros usuários, mas isso não significa anonimato absoluto perante a plataforma. Informações internas podem ser mantidas para autenticação, segurança, prevenção de abuso, cumprimento legal e funcionamento do DeepMatch.</p>
       </LegalSection>
       <LegalSection title="8. Moderação, bloqueios e suspensão">
         <p>O Real Me pode limitar recursos, remover conteúdo, bloquear comunicações, suspender ou encerrar contas quando houver indícios de violação destes Termos, risco a outros usuários, fraude, abuso, obrigação legal ou necessidade de proteção da plataforma. Sempre que possível e apropriado, o usuário poderá receber informação sobre a medida aplicada.</p>
       </LegalSection>
       <LegalSection title="9. Planos, recursos e disponibilidade">
         <p>Recursos gratuitos, limites de uso, modelos de IA, planos e funcionalidades podem ser ajustados ao longo do pré-lançamento. Quando houver cobrança, preço, periodicidade e condições serão informados antes da contratação.</p>
       </LegalSection>
       <LegalSection title="10. Limitações técnicas">
         <p>O serviço pode passar por manutenção, indisponibilidade de fornecedores, limites de API, falhas de rede ou alterações técnicas. Trabalhamos para manter continuidade, mas não prometemos disponibilidade ininterrupta.</p>
       </LegalSection>
       <LegalSection title="11. Propriedade intelectual">
         <p>Marca, identidade visual, software, textos institucionais e elementos próprios do Real Me são protegidos na forma da lei. O uso da plataforma não transfere propriedade sobre esses elementos.</p>
       </LegalSection>
       <LegalSection title="12. Contato e legislação aplicável">
         <p>Estes Termos são interpretados conforme a legislação brasileira, inclusive normas de proteção de dados e de defesa do consumidor quando aplicáveis.</p>
         <MailButton subject="Termos de Uso - Real Me">Falar com o Real Me</MailButton>
       </LegalSection>
     </LegalPage>
   )
 }

 function SegurancaPrivacidade() {
   return (
     <LegalPage eyebrow="SEGURANÇA" title="Segurança e Privacidade" intro="Privacidade no Real Me depende tanto das proteções técnicas da plataforma quanto das escolhas feitas por cada pessoa ao compartilhar sua história.">
       <LegalSection title="Como protegemos a experiência">
         <p>Utilizamos autenticação, controles de acesso, regras de banco, funções de backend e mecanismos de moderação para reduzir acessos indevidos e limitar ações incompatíveis com a proposta da plataforma.</p>
         <p>O Real Me registra apenas informações técnicas necessárias para funcionamento, segurança, prevenção de fraude e investigação de incidentes, conforme aplicável.</p>
       </LegalSection>
       <LegalSection title="Como você pode se proteger">
         <p>Use senha exclusiva, não compartilhe códigos de acesso, evite publicar telefone, e-mail, endereço, documentos ou dados bancários em relatos e chats, e desconfie de pedidos de dinheiro ou de conversas que insistam em sair da plataforma.</p>
       </LegalSection>
       <LegalSection title="O que significa anônimo no Real Me">
         <p>Quando um recurso é apresentado como anônimo, isso significa que sua identidade cadastrada não é exibida aos demais usuários naquele contexto. A plataforma ainda pode manter internamente identificadores necessários para autenticação, segurança e funcionamento.</p>
       </LegalSection>
       <LegalSection title="Incidentes e suspeitas">
         <p>Se perceber acesso indevido, exposição de dados, comportamento abusivo ou outra situação de segurança, informe o ocorrido pelo canal oficial.</p>
         <MailButton subject="Segurança - Real Me">Reportar problema de segurança</MailButton>
       </LegalSection>
     </LegalPage>
   )
 }

 function DiretrizesComunidade() {
   return (
     <LegalPage eyebrow="COMUNIDADE" title="Diretrizes da Comunidade" intro="O Real Me foi criado para permitir conversas respeitosas entre pessoas que podem estar em momentos vulneráveis. Estas regras se aplicam a relatos, matches, chats, perfis e demais áreas sociais.">
       <LegalSection title="Respeito é obrigatório">
         <p>Não são permitidos assédio, humilhação, perseguição, intimidação, ameaças, discriminação, discurso de ódio, exploração, chantagem ou incentivo à violência.</p>
       </LegalSection>
       <LegalSection title="Proteja dados pessoais">
         <p>Não publique dados pessoais de terceiros sem autorização. Evite solicitar telefone, endereço, documentos, senhas, informações bancárias ou outros dados desnecessários.</p>
       </LegalSection>
       <LegalSection title="Sem golpes, spam ou manipulação">
         <p>É proibido pedir dinheiro de forma enganosa, promover esquemas, enviar spam, realizar publicidade abusiva, se passar por outra pessoa ou tentar manipular usuários vulneráveis.</p>
       </LegalSection>
       <LegalSection title="Conteúdo e segurança">
         <p>Não use a plataforma para organizar atividades ilegais, explorar menores, divulgar material sexual envolvendo menores, incentivar automutilação, suicídio, violência ou instruções perigosas. Conteúdo desse tipo pode ser restringido e, quando necessário, encaminhado às autoridades competentes nos termos da lei.</p>
       </LegalSection>
       <LegalSection title="Profissionais e limites éticos">
         <p>Profissionais devem atuar dentro de suas habilitações, registros e deveres éticos. É proibido prometer resultados garantidos, explorar vulnerabilidade, solicitar pagamentos fora dos fluxos autorizados ou utilizar o Real Me para práticas incompatíveis com sua regulamentação profissional.</p>
       </LegalSection>
       <LegalSection title="Consequências">
         <p>Violações podem resultar em advertência, restrição de chat, remoção de conteúdo, bloqueio de funcionalidades, suspensão ou encerramento da conta, conforme gravidade e contexto.</p>
       </LegalSection>
     </LegalPage>
   )
 }

 function Denunciar() {
   return (
     <LegalPage eyebrow="DENÚNCIAS" title="Denunciar usuário, conteúdo ou comportamento" intro="Se algo dentro do Real Me parecer abusivo, fraudulento, ameaçador, invasivo ou incompatível com as Diretrizes da Comunidade, queremos receber sua denúncia.">
       <LegalSection title="O que pode ser denunciado">
         <p>Assédio ou ameaça; discurso de ódio; fraude ou pedido suspeito de dinheiro; tentativa insistente de obter dados pessoais; exposição de informações privadas; conteúdo ilegal; perfil falso; abuso profissional; spam; tentativa de levar a conversa para fora da plataforma de forma suspeita; ou qualquer comportamento que gere risco.</p>
       </LegalSection>
       <LegalSection title="O que enviar">
         <p>Informe, quando possível, o tipo de ocorrência, data aproximada, tela em que aconteceu, identificador do match ou atendimento e uma descrição objetiva. Não envie senhas ou dados bancários.</p>
       </LegalSection>
       <LegalSection title="Situações urgentes">
         <p>O canal de denúncias do Real Me não é um serviço de emergência e pode não ser acompanhado em tempo real. Em caso de perigo imediato, procure os serviços de emergência adequados da sua região.</p>
       </LegalSection>
       <MailButton subject="DENÚNCIA - Real Me">Enviar denúncia</MailButton>
     </LegalPage>
   )
 }

 function FaleConosco() {
   return (
     <LegalPage eyebrow="CONTATO" title="Fale Conosco" intro="Use o canal oficial para dúvidas, suporte de conta, privacidade, segurança, profissionais, cobrança ou sugestões sobre o Real Me.">
       <LegalSection title="Canal oficial">
         <p><strong>E-mail:</strong> {CONTACT_EMAIL}</p>
         <p>Ao entrar em contato, informe o assunto e descreva o problema sem compartilhar sua senha. Para solicitações envolvendo uma conta, poderemos pedir confirmação de identidade antes de fornecer ou alterar dados.</p>
       </LegalSection>
       <LegalSection title="Assuntos de privacidade e LGPD">
         <p>Pedidos de acesso, correção, revogação de consentimento e exclusão podem ser enviados pelo mesmo e-mail, com o assunto “Privacidade e LGPD”.</p>
       </LegalSection>
       <MailButton subject="Contato - Real Me">Abrir meu e-mail</MailButton>
     </LegalPage>
   )
 }

 function SobreIA() {
   return (
     <LegalPage eyebrow="TRANSPARÊNCIA" title="Sobre a IA do Real Me" intro="A inteligência artificial é uma ferramenta de apoio. Ela não substitui pessoas, profissionais qualificados nem decisões humanas importantes.">
       <LegalSection title="Onde a IA é usada">
         <p>A IA pode analisar relatos para criar características estruturadas, apoiar a comparação de experiências no DeepMatch, conversar com o usuário e gerar resumos de sessões.</p>
       </LegalSection>
       <LegalSection title="Limitações">
         <p>Modelos de IA podem errar, interpretar um relato de forma incompleta, produzir informações imprecisas ou responder de maneira que não reflita exatamente a intenção do usuário. Não tome decisões médicas, psicológicas, jurídicas, financeiras ou de segurança apenas com base na IA.</p>
       </LegalSection>
       <LegalSection title="Provedor atual">
         <p>Atualmente, determinados recursos de IA do Real Me utilizam infraestrutura da Groq e modelos disponibilizados por esse provedor. A arquitetura pode mudar por motivos de desempenho, segurança, custo, disponibilidade ou qualidade.</p>
       </LegalSection>
       <LegalSection title="Dados enviados para processamento">
         <p>Para responder ou analisar, o conteúdo necessário pode ser enviado ao provedor de IA. Evite incluir dados pessoais desnecessários, documentos, senhas, dados bancários ou informações de terceiros.</p>
       </LegalSection>
       <LegalSection title="DeepMatch não é diagnóstico">
         <p>Percentuais de compatibilidade e categorias são estimativas de similaridade entre experiências. Eles não representam avaliação psicológica, diagnóstico, previsão de comportamento ou certificação de que duas pessoas são seguras ou compatíveis em todos os aspectos.</p>
       </LegalSection>
     </LegalPage>
   )
 }

 function MeusDados() {
   return (
     <LegalPage eyebrow="SEUS DADOS" title="Meus Dados e Exclusão de Conta" intro="Você pode solicitar informações e exercer direitos relacionados aos seus dados pessoais pelo canal oficial do Real Me.">
       <LegalSection title="Solicitações disponíveis">
         <p>Você pode solicitar confirmação de tratamento, acesso, correção, informações sobre compartilhamentos, revogação do consentimento de pesquisas e, quando aplicável, exclusão de dados e da conta.</p>
       </LegalSection>
       <LegalSection title="Exclusão da conta">
         <p>A exclusão pode tornar indisponíveis relatos privados, matches, histórico de IA, configurações e outros recursos vinculados à conta. Alguns registros podem precisar ser preservados pelo período necessário para obrigações legais, prevenção de fraude, segurança, defesa de direitos ou cumprimento de obrigações contratuais.</p>
       </LegalSection>
       <LegalSection title="Como solicitar">
         <p>Envie a solicitação a partir do e-mail associado à conta sempre que possível e informe claramente o direito que deseja exercer. Poderemos solicitar confirmação de identidade para evitar que terceiros acessem ou excluam seus dados.</p>
       </LegalSection>
       <MailButton subject="MEUS DADOS / EXCLUSÃO DE CONTA - Real Me">Solicitar meus dados ou exclusão</MailButton>
     </LegalPage>
   )
 }

 function PublicInfoPage({ path }) {
   switch (path) {
     case routes.privacidade:
       return <PoliticaPrivacidade />
     case routes.termos:
       return <TermosUso />
     case routes.seguranca:
       return <SegurancaPrivacidade />
     case routes.diretrizes:
       return <DiretrizesComunidade />
     case routes.denunciar:
       return <Denunciar />
     case routes.contato:
       return <FaleConosco />
     case routes.sobreIA:
       return <SobreIA />
     case routes.meusDados:
       return <MeusDados />
     default:
       return null
   }
 }

 function Footer() {
   const links = [
     ["Privacidade", routes.privacidade],
     ["Termos de Uso", routes.termos],
     ["Segurança", routes.seguranca],
     ["Diretrizes", routes.diretrizes],
     ["Denunciar", routes.denunciar],
     ["Fale Conosco", routes.contato],
     ["Sobre a IA", routes.sobreIA],
     ["Meus Dados", routes.meusDados],
   ]

   return (
     <footer
       style={{
         width: "min(1180px, calc(100% - 32px))",
         margin: "24px auto 32px",
         padding: "22px 0 10px",
         borderTop: "1px solid rgba(255,255,255,.10)",
       }}
     >
       <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
         {links.map(([label, route]) => (
           <button key={route} className="link" onClick={() => navigate(route)}>
             {label}
           </button>
         ))}
       </div>
       <p className="muted" style={{ textAlign: "center", marginTop: 16, fontSize: 13 }}>
         Real Me • DeepMatch • Responsável: Everaldo S. Fontes • {CONTACT_EMAIL}
       </p>
       <p className="muted" style={{ textAlign: "center", marginTop: 6, fontSize: 12 }}>
         A IA e o DeepMatch são recursos tecnológicos de apoio e não substituem atendimento profissional ou serviços de emergência.
       </p>
     </footer>
   )
 }

 function Shell({ session, access, accountStatus, children }) {
   function scrollToHowItWorks() {
     const target = document.getElementById("como-funciona")
 
     if (target) {
       target.scrollIntoView({
         behavior: "smooth",
         block: "start",
       })
       return
     }
 
     navigate(routes.landing)
 
     setTimeout(() => {
       document
         .getElementById("como-funciona")
         ?.scrollIntoView({
           behavior: "smooth",
           block: "start",
         })
     }, 100)
   }
 
   return (
     <div className="app">
       {!session && (
         <header className="topbar">
           <button
             className="brand"
             onClick={() => navigate(routes.landing)}
           >
             <RealMeLogo compact />
             <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6 }}>
               Real Me <span>• DeepMatch</span>
             </span>
           </button>
 
           <nav className="nav">
             <button onClick={() => navigate(routes.landing)}>
               Início
             </button>
             <button onClick={scrollToHowItWorks}>
               Como funciona
             </button>
             <button onClick={() => navigate(routes.login)}>
               Fazer login
             </button>
             <button onClick={() => navigate(routes.cadastro)}>
               Criar conta
             </button>
           </nav>
         </header>
       )}
 
       {session && (
         <header className="topbar">
           <button
             className="brand"
             onClick={() => navigate(routes.home)}
           >
             <RealMeLogo compact />
             <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6 }}>
               Real Me <span>• DeepMatch</span>
             </span>
           </button>
 
           <nav className="nav">
             <button onClick={() => navigate(routes.home)}>
               Início
             </button>
 
             {access?.isUser && (
               <>
                 <button onClick={() => navigate(routes.relato)}>
                   DeepMatch
                 </button>
                 <button onClick={() => navigate(routes.matches)}>
                   Meus Matches
                 </button>
                 <button onClick={() => navigate(routes.ia)}>
                   IA
                 </button>
                 <button onClick={() => navigate(routes.profissionais)}>
                   Profissionais
                 </button>
                 <button onClick={() => navigate(routes.atendimentos)}>
                   Meus Atendimentos
                 </button>
                 <button onClick={() => navigate(routes.financeiroUsuario)}>
                   Meu Financeiro
                 </button>
                 <button onClick={() => navigate(routes.biblioteca)}>
                   Biblioteca
                 </button>
                 <button onClick={() => navigate(routes.planos)}>
                   Planos
                 </button>
                 <button onClick={() => navigate(routes.perfil)}>
                   Meu Perfil
                 </button>
               </>
             )}
 
             {access?.isProfessional && (
               <>
                 <button onClick={() => navigate(routes.painelProfissional)}>
                   Painel Profissional
                 </button>
                 <button onClick={() => navigate(routes.perfil)}>
                   Minha Conta
                 </button>
               </>
             )}
 
             {access?.isAdmin && (
               <>
                 <button onClick={() => navigate(routes.admin)}>
                   Admin
                 </button>
                 <button onClick={() => navigate(routes.perfil)}>
                   Minha Conta
                 </button>
               </>
             )}
           </nav>
 
           <div
             style={{
               display: "flex",
               alignItems: "center",
               gap: 8,
             }}
           >
             <NotificationBell session={session} accountStatus={accountStatus} />
 
             <button
               className="ghost"
               onClick={async () => {
                 await supabase.auth.signOut()
                 window.location.replace(routes.landing)
               }}
             >
               Sair
             </button>
           </div>
         </header>
       )}
 
       {session &&
         accountStatus?.restriction?.chat_restrito === true && (
           <div
             className="notice"
             style={{
               margin: "16px auto 0",
               width: "min(1180px, calc(100% - 32px))",
             }}
           >
             <strong>Chat temporariamente restrito.</strong>{" "}
             {cleanDbText(
               accountStatus.restriction.motivo_atual
             ) || "Consulte seus avisos administrativos."}
           </div>
         )}
 
       <main className="page">{children}</main>
       <Footer />
     </div>
   )
 }
 
 function Landing({ session }) {
   const [muralRelatos, setMuralRelatos] = useState([])
   const [muralLoading, setMuralLoading] = useState(true)

   const features = [
     ["DeepMatch", "Compartilhe o que está vivendo e encontre pessoas com experiências realmente semelhantes."],
     ["IA de apoio", "Converse com uma IA voltada a acolhimento, reflexão e organização de ideias."],
     ["Profissionais", "Encontre profissionais cadastrados e solicite atendimento diretamente pela plataforma."],
     ["Biblioteca", "Acesse materiais gratuitos e conteúdos premium para apoiar sua jornada."],
   ]

   const faseLabels = {
     estou_passando_agora: "Estou passando por isso agora",
     ja_passei_por_isso: "Já passei por isso",
     estou_recomecando: "Estou recomeçando",
     conquista: "Uma conquista",
     quero_compartilhar_aprendizado: "Quero compartilhar o que aprendi",
   }

   useEffect(() => {
     let active = true

     callEdgeFunction("listar-mural-publico", {})
       .then((data) => {
         if (!active) return
         setMuralRelatos(
           Array.isArray(data?.relatos)
             ? data.relatos
             : []
         )
       })
       .catch((error) => {
         console.error("Mural público:", error)
       })
       .finally(() => {
         if (active) setMuralLoading(false)
       })

     return () => {
       active = false
     }
   }, [])

   function iniciarCadastroProfissional() {
     if (session) {
       navigate(routes.cadastroProfissional)
       return
     }

     sessionStorage.setItem(
       "realme_after_login",
       routes.cadastroProfissional
     )
     navigate(routes.cadastro)
   }

   function comecarPlanoFree() {
     if (session) {
       navigate(routes.home)
     } else {
       navigate(routes.cadastro)
     }
   }

   function interessePremium() {
     navigate(routes.planos)
   }

   return (
     <div>
       <section
         className="hero"
         style={{
           position: "relative",
           overflow: "hidden",
           border: "1px solid rgba(236,72,153,.22)",
           boxShadow: "0 28px 90px rgba(124,58,237,.18)",
         }}
       >
         <div className="eyebrow">REAL ME • DEEPMATCH</div>
         <h1>O que você está vivendo hoje?</h1>

         <p style={{ maxWidth: 790, fontSize: "1.08rem" }}>
           Uma conquista. Uma perda. Um medo. Um recomeço.
           Uma decepção. Uma alegria. Um fracasso. Um sonho.
           <strong> Existe alguém que pode entender porque já viveu algo parecido.</strong>
         </p>

         <p className="muted" style={{ maxWidth: 760 }}>
           Conte sua história em um ambiente acolhedor, encontre
           experiências semelhantes, converse com uma IA de apoio
           e, quando quiser, encontre profissionais dentro da plataforma.
         </p>

         <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 28 }}>
           {session ? (
             <button className="primary" onClick={() => navigate(routes.relato)}>
               Contar o que estou vivendo
             </button>
           ) : (
             <>
               <button className="primary" onClick={() => navigate(routes.cadastro)}>
                 Criar minha conta grátis
               </button>
               <button className="ghost" onClick={() => navigate(routes.login)}>
                 Já tenho conta
               </button>
             </>
           )}
         </div>

         <div className="chips" style={{ marginTop: 22 }}>
           <span>Desabafo sem julgamento</span>
           <span>DeepMatch por experiência</span>
           <span>Privacidade</span>
           <span>Apoio profissional</span>
         </div>
       </section>

       <section className="panel" style={{ marginTop: 24 }}>
         <div className="eyebrow">HISTÓRIAS REAIS • PESSOAS ANÔNIMAS</div>
         <h2>Às vezes, ler “eu também passei por isso” muda o dia de alguém.</h2>
         <p className="muted">
           Os relatos abaixo aparecem somente quando a própria pessoa
           autoriza a publicação anônima no mural. Nenhum nome, e-mail,
           CEP ou localização individual é exibido.
         </p>

         {muralLoading ? (
           <div className="notice">Carregando histórias...</div>
         ) : muralRelatos.length === 0 ? (
           <div className="notice">
             As primeiras histórias anônimas aparecerão aqui
             quando os usuários autorizarem a publicação.
           </div>
         ) : (
           <div className="grid" style={{ marginTop: 18 }}>
             {muralRelatos.slice(0, 6).map((item) => (
               <article className="card" key={item.id}>
                 <div className="eyebrow">
                   {faseLabels[item.fase_experiencia] || "RELATO ANÔNIMO"}
                 </div>
                 <p style={{ fontSize: "1.02rem", lineHeight: 1.65 }}>
                   “{item.trecho}”
                 </p>
                 <div className="chips">
                   <span>Anônimo</span>
                   <span>Real Me</span>
                 </div>
               </article>
             ))}
           </div>
         )}

         {!session && (
           <div
             className="card"
             style={{
               marginTop: 22,
               textAlign: "center",
               border: "1px solid rgba(236,72,153,.28)",
             }}
           >
             <div className="eyebrow">SUA HISTÓRIA TAMBÉM IMPORTA</div>
             <h2>Você não precisa guardar tudo sozinho.</h2>
             <p className="muted">
               Crie sua conta gratuitamente, compartilhe o que está
               vivendo e descubra quem realmente entende sua experiência.
             </p>
             <button className="primary" onClick={() => navigate(routes.cadastro)}>
               Quero fazer parte do Real Me
             </button>
           </div>
         )}
       </section>

       <section className="grid" style={{ marginTop: 18 }}>
         {features.map(([title, description]) => (
           <article className="card" key={title}>
             <h3>{title}</h3>
             <p>{description}</p>
           </article>
         ))}
       </section>

       <section className="panel" style={{ marginTop: 24 }}>
         <div className="eyebrow">PARA PROFISSIONAIS</div>
         <h2>Profissional, cadastre-se para fazer parte do Real Me.</h2>
         <p className="muted">
           Crie seu perfil profissional, envie seus dados para verificação e,
           após a aprovação, receba solicitações de atendimento diretamente
           pela plataforma.
         </p>
         <button
           className="primary"
           onClick={iniciarCadastroProfissional}
           style={{ marginTop: 12 }}
         >
           Profissional, faça seu cadastro
         </button>
       </section>

       <section id="planos" className="panel" style={{ marginTop: 24 }}>
         <div className="eyebrow">PLANOS REAL ME</div>
         <h2>Comece grátis e aumente seu acesso quando precisar.</h2>
         <p className="muted">
           A conta Free permite experimentar os principais recursos do Real Me.
           Para quem deseja conversar com a IA em mais dias da semana, o plano
           Premium amplia esse acesso.
         </p>

         <div className="grid" style={{ marginTop: 20 }}>
           <article className="card">
             <div className="eyebrow">FREE</div>
             <h3>R$ 0</h3>
             <p><strong>3 sessões de IA por semana</strong></p>
             <p>DeepMatch e Meus Matches</p>
             <p><strong>Atendimentos profissionais — em breve</strong></p>
             <p>Acesso aos profissionais</p>
             <p>Meus Atendimentos</p>
             <p>Biblioteca gratuita</p>
             <button
               className="primary small"
               onClick={comecarPlanoFree}
               style={{ marginTop: 12 }}
             >
               Começar grátis
             </button>
           </article>

           <article className="card">
             <div className="eyebrow">PREMIUM</div>
             <h3>Mais acesso e continuidade</h3>
             <p><strong>IA disponível em mais dias da semana</strong></p>
             <p>Todos os recursos da conta Free</p>
             <p><strong>Atendimentos profissionais sem limite mensal</strong></p>
             <p>Maior continuidade no uso da IA</p>
             <p>Recursos Premium da biblioteca</p>
             <button
               className="primary small"
               onClick={interessePremium}
               style={{ marginTop: 12 }}
             >
               Ver Premium
             </button>
           </article>
         </div>
       </section>
     </div>
   )
 }

 function Login() {
   const [email, setEmail] = useState("")
   const [password, setPassword] = useState("")
   const [showPassword, setShowPassword] = useState(false)
   const [busy, setBusy] = useState(false)
   const [error, setError] = useState("")

   async function salvarCadastroPendente() {
     const raw =
       sessionStorage.getItem(
         "realme_pending_profile"
       )

     if (!raw) return

     let perfil

     try {
       perfil = JSON.parse(raw)
     } catch {
       sessionStorage.removeItem(
         "realme_pending_profile"
       )
       return
     }

     try {
       await callEdgeFunction(
         "salvar-perfil-usuario",
         perfil
       )

       sessionStorage.removeItem(
         "realme_pending_profile"
       )
     } catch (profileError) {
       console.error(
         "Não foi possível concluir o cadastro privado:",
         profileError
       )

       throw new Error(
         profileError?.data?.error ||
           profileError?.message ||
           "Seu login foi realizado, mas não foi possível concluir seus dados de cadastro."
       )
     }
   }

   async function submit(event) {
     event.preventDefault()
     setBusy(true)
     setError("")

     try {
       const { data, error: authError } =
         await supabase.auth.signInWithPassword({
           email: email.trim(),
           password,
         })

       if (authError || !data?.session) {
         setError("E-mail ou senha incorretos.")
         return
       }

       await salvarCadastroPendente()

       const nextRoute =
         sessionStorage.getItem(
           "realme_after_login"
         )

       if (nextRoute) {
         sessionStorage.removeItem(
           "realme_after_login"
         )
         navigate(nextRoute)
       } else {
         navigate(routes.home)
       }
     } catch (loginError) {
       setError(
         loginError?.message ||
           "Não foi possível entrar agora. Tente novamente."
       )
     } finally {
       setBusy(false)
     }
   }

   return (
     <section className="auth-wrap">
       <div className="auth-card">
         <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
           <RealMeLogo />
         </div>
         <div className="eyebrow">REAL ME • DEEP MATCH</div>
         <h1>Bem-vindo de volta</h1>
         <p>Entre para continuar sua jornada no DeepMatch.</p>

         <form onSubmit={submit} className="form">
           <label>
             E-mail
             <input
               type="email"
               value={email}
               onChange={(event) => setEmail(event.target.value)}
               required
             />
           </label>

           <label>
             Senha
             <div style={{ position: "relative" }}>
               <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required style={{ paddingRight: 52 }} />
               <button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} title={showPassword ? "Ocultar senha" : "Mostrar senha"} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", width: 36, height: 36, display: "grid", placeItems: "center", border: 0, borderRadius: 10, background: "transparent", color: "#c8d5e9", fontSize: 20, cursor: "pointer", padding: 0 }}>
                 {showPassword ? "🙈" : "👁️"}
               </button>
             </div>
           </label>

           {error && <div className="error">{error}</div>}

           <button className="primary" disabled={busy}>
             {busy ? "Entrando..." : "Continuar"}
           </button>
         </form>

         <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center", marginTop: 12 }}>
           <button className="link" onClick={() => navigate(routes.esqueciSenha)}>
             Esqueci minha senha
           </button>
           <button className="link" onClick={() => navigate(routes.cadastro)}>
             Registre-se grátis
           </button>
         </div>
       </div>
     </section>
   )
 }

 
 function EsqueciSenha() {
   const [email, setEmail] = useState("")
   const [busy, setBusy] = useState(false)
   const [message, setMessage] = useState("")
 
   async function enviar(event) {
     event.preventDefault()
 
     if (!email.trim()) {
       setMessage("Informe seu e-mail.")
       return
     }
 
     try {
       setBusy(true)
       setMessage("")
 
       const redirectTo =
         `${window.location.origin}${routes.redefinirSenha}`
 
       const { error } =
         await supabase.auth.resetPasswordForEmail(
           email.trim(),
           { redirectTo }
         )
 
       if (error) throw error
 
       setMessage(
         "Se o e-mail estiver cadastrado, enviaremos um link para redefinir sua senha."
       )
     } catch (error) {
       setMessage(
         error?.message ||
         "Não foi possível enviar o e-mail de recuperação."
       )
     } finally {
       setBusy(false)
     }
   }
 
   return (
     <section className="auth-wrap">
       <div className="auth-card">
         <div className="eyebrow">REAL ME</div>
         <h1>Recuperar senha</h1>
         <p>Informe o e-mail usado no cadastro.</p>
 
         <form className="form" onSubmit={enviar}>
           <label>
             E-mail
             <input
               type="email"
               value={email}
               onChange={(event) => setEmail(event.target.value)}
               required
             />
           </label>
 
           {message && <div className="notice">{message}</div>}
 
           <button className="primary" disabled={busy}>
             {busy ? "Enviando..." : "Enviar link de recuperação"}
           </button>
         </form>
 
         <button className="link" onClick={() => navigate(routes.login)}>
           Voltar para o login
         </button>
       </div>
     </section>
   )
 }
 
 function RedefinirSenha() {
   const [password, setPassword] = useState("")
   const [confirmPassword, setConfirmPassword] = useState("")
   const [showPassword, setShowPassword] = useState(false)
   const [showConfirmPassword, setShowConfirmPassword] = useState(false)
   const [busy, setBusy] = useState(false)
   const [message, setMessage] = useState("")
 
   async function salvar(event) {
     event.preventDefault()
 
     if (password.length < 6) {
       setMessage("A senha deve ter pelo menos 6 caracteres.")
       return
     }
 
     if (password !== confirmPassword) {
       setMessage("As senhas não coincidem.")
       return
     }
 
     try {
       setBusy(true)
       setMessage("")
 
       const { error } = await supabase.auth.updateUser({
         password,
       })
 
       if (error) throw error
 
       setMessage("Senha atualizada com sucesso.")
 
       setTimeout(() => {
         navigate(routes.home)
       }, 800)
     } catch (error) {
       setMessage(
         error?.message ||
         "Não foi possível atualizar sua senha. Abra novamente o link recebido por e-mail."
       )
     } finally {
       setBusy(false)
     }
   }
 
   return (
     <section className="auth-wrap">
       <div className="auth-card">
         <div className="eyebrow">REAL ME</div>
         <h1>Definir nova senha</h1>
 
         <form className="form" onSubmit={salvar}>
           <label>
             Nova senha
             <div style={{ position: "relative" }}>
               <input type={showPassword ? "text" : "password"} minLength="6" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required style={{ paddingRight: 52 }} />
               <button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} title={showPassword ? "Ocultar senha" : "Mostrar senha"} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", width: 36, height: 36, display: "grid", placeItems: "center", border: 0, borderRadius: 10, background: "transparent", color: "#c8d5e9", fontSize: 20, cursor: "pointer", padding: 0 }}>
                 {showPassword ? "🙈" : "👁️"}
               </button>
             </div>
           </label>
 
           <label>
             Confirmar nova senha
             <div style={{ position: "relative" }}>
               <input type={showConfirmPassword ? "text" : "password"} minLength="6" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" required style={{ paddingRight: 52 }} />
               <button type="button" onClick={() => setShowConfirmPassword((current) => !current)} aria-label={showConfirmPassword ? "Ocultar senha" : "Mostrar senha"} title={showConfirmPassword ? "Ocultar senha" : "Mostrar senha"} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", width: 36, height: 36, display: "grid", placeItems: "center", border: 0, borderRadius: 10, background: "transparent", color: "#c8d5e9", fontSize: 20, cursor: "pointer", padding: 0 }}>
                 {showConfirmPassword ? "🙈" : "👁️"}
               </button>
             </div>
           </label>
 
           {message && <div className="notice">{message}</div>}
 
           <button className="primary" disabled={busy}>
             {busy ? "Salvando..." : "Salvar nova senha"}
           </button>
         </form>
       </div>
     </section>
   )
 }
 
 function Cadastro() {
   const [nome, setNome] = useState("")
   const [dataNascimento, setDataNascimento] = useState("")
   const [cep, setCep] = useState("")
   const [endereco, setEndereco] = useState(null)
   const [cepBusy, setCepBusy] = useState(false)
   const [consentimentoPesquisa, setConsentimentoPesquisa] =
     useState(false)
   const [email, setEmail] = useState("")
   const [password, setPassword] = useState("")
   const [showPassword, setShowPassword] = useState(false)
   const [aceiteTermos, setAceiteTermos] = useState(false)
   const [busy, setBusy] = useState(false)
   const [message, setMessage] = useState("")

   function formatCep(value) {
     const digits =
       String(value || "")
         .replace(/\D/g, "")
         .slice(0, 8)

     if (digits.length <= 5) return digits

     return `${digits.slice(0, 5)}-${digits.slice(5)}`
   }

   async function consultarCep(rawCep) {
     const digits =
       String(rawCep || "")
         .replace(/\D/g, "")

     if (digits.length !== 8) {
       setEndereco(null)
       return
     }

     try {
       setCepBusy(true)

       const response = await fetch(
         `https://viacep.com.br/ws/${digits}/json/`
       )

       const data =
         await response.json()

       if (
         !response.ok ||
         data?.erro === true
       ) {
         setEndereco(null)
         setMessage(
           "CEP não encontrado. Confira o número informado."
         )
         return
       }

       setEndereco({
         bairro:
           String(data?.bairro || "").trim(),
         cidade:
           String(data?.localidade || "").trim(),
         estado:
           String(data?.uf || "").trim(),
         codigo_ibge:
           String(data?.ibge || "").trim(),
       })

       setMessage("")
     } catch {
       setEndereco(null)
       setMessage(
         "Não foi possível consultar o CEP agora. Você pode tentar novamente."
       )
     } finally {
       setCepBusy(false)
     }
   }

   async function submit(event) {
     event.preventDefault()
     setBusy(true)
     setMessage("")

     try {
       const cleanCep =
         cep.replace(/\D/g, "")

       if (!aceiteTermos) {
         setMessage(
           "Para criar sua conta, aceite os Termos de Uso e a Política de Privacidade."
         )
         return
       }

       if (dataNascimento) {
         const nascimento = new Date(`${dataNascimento}T00:00:00`)
         const hoje = new Date()
         let idade = hoje.getFullYear() - nascimento.getFullYear()
         const mes = hoje.getMonth() - nascimento.getMonth()
         if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) idade -= 1

         if (!Number.isFinite(idade) || idade < 18) {
           setMessage(
             "Nesta fase de pré-lançamento, o Real Me está disponível apenas para maiores de 18 anos."
           )
           return
         }
       }

       if (nome.trim().length < 3) {
         setMessage(
           "Informe seu nome completo."
         )
         return
       }

       if (!dataNascimento) {
         setMessage(
           "Informe sua data de nascimento."
         )
         return
       }

       if (cleanCep.length !== 8) {
         setMessage(
           "Informe um CEP válido."
         )
         return
       }

       if (!endereco) {
         await consultarCep(cleanCep)

         // O backend fará nova validação do CEP.
         // A ausência do preview não impede a tentativa.
       }

       const perfilPrivado = {
         nome_completo:
           nome.trim(),
         data_nascimento:
           dataNascimento,
         cep:
           cleanCep,
         consentimento_pesquisa:
           consentimentoPesquisa,
       }

       const { data, error } =
         await supabase.auth.signUp({
           email: email.trim(),
           password,
           options: {
             emailRedirectTo: `${window.location.origin}${routes.login}`,
             data: {
               nome:
                 nome.trim(),
               aceite_termos: true,
               aceite_termos_em: new Date().toISOString(),
               versao_termos: LEGAL_VERSION,
               versao_privacidade: LEGAL_VERSION,
             },
           },
         })

       if (error) {
         setMessage(error.message)
         return
       }

       if (data?.session) {
         try {
           await callEdgeFunction(
             "salvar-perfil-usuario",
             perfilPrivado
           )
         } catch (profileError) {
           console.error(profileError)

           sessionStorage.setItem(
             "realme_pending_profile",
             JSON.stringify(perfilPrivado)
           )

           setMessage(
             "Sua conta foi criada, mas ainda precisamos concluir seus dados privados. Faça login para finalizar."
           )

           return
         }

         const nextRoute =
           sessionStorage.getItem(
             "realme_after_login"
           )

         if (nextRoute) {
           sessionStorage.removeItem(
             "realme_after_login"
           )
           navigate(nextRoute)
         } else {
           navigate(routes.home)
         }
       } else {
         // Quando confirmação de e-mail está ativa, ainda não há
         // sessão autenticada. Guardamos os dados apenas nesta
         // sessão do navegador e concluímos no primeiro login.
         sessionStorage.setItem(
           "realme_pending_profile",
           JSON.stringify(perfilPrivado)
         )

         setMessage(
           "Cadastro realizado. Confirme seu e-mail e depois faça login para concluir automaticamente seu cadastro privado."
         )
       }
     } catch {
       setMessage(
         "Não foi possível concluir seu cadastro agora."
       )
     } finally {
       setBusy(false)
     }
   }

   return (
     <section className="auth-wrap">
       <div
         className="auth-card"
         style={{
           width: "min(680px, 100%)",
         }}
       >
         <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
           <RealMeLogo />
         </div>

         <div className="eyebrow">
           REAL ME • DEEP MATCH
         </div>
         <h1>Crie sua conta</h1>

         <p className="muted">
           Seus dados cadastrais são privados e não aparecem
           para outros usuários do Real Me.
         </p>

         <form onSubmit={submit} className="form">
           <label>
             Nome completo
             <input
               value={nome}
               onChange={(event) =>
                 setNome(event.target.value)
               }
               autoComplete="name"
               required
             />
           </label>

           <label>
             Data de nascimento
             <input
               type="date"
               value={dataNascimento}
               onChange={(event) =>
                 setDataNascimento(
                   event.target.value
                 )
               }
               required
             />
           </label>

           <label>
             CEP
             <input
               inputMode="numeric"
               value={cep}
               onChange={(event) => {
                 const formatted =
                   formatCep(event.target.value)

                 setCep(formatted)

                 const digits =
                   formatted.replace(/\D/g, "")

                 if (digits.length < 8) {
                   setEndereco(null)
                 }

                 if (digits.length === 8) {
                   void consultarCep(digits)
                 }
               }}
               placeholder="00000-000"
               autoComplete="postal-code"
               required
             />
           </label>

           {cepBusy && (
             <div className="notice">
               Localizando seu CEP...
             </div>
           )}

           {!cepBusy && endereco && (
             <div className="notice">
               <strong>Localização encontrada</strong>
               <br />
               {endereco.bairro
                 ? `${endereco.bairro} • `
                 : ""}
               {endereco.cidade} • {endereco.estado}
               <br />
               <span className="muted">
                 Essas informações são privadas e servem
                 para personalização e estatísticas agregadas.
               </span>
             </div>
           )}

           <label>
             E-mail
             <input
               type="email"
               value={email}
               onChange={(event) =>
                 setEmail(event.target.value)
               }
               autoComplete="email"
               required
             />
           </label>

           <label>
             Senha
             <div
               style={{
                 position: "relative",
                 width: "100%",
               }}
             >
               <input
                 type={showPassword ? "text" : "password"}
                 minLength="6"
                 value={password}
                 onChange={(event) =>
                   setPassword(event.target.value)
                 }
                 autoComplete="new-password"
                 required
                 style={{
                   paddingRight: 52,
                 }}
               />

               <button
                 type="button"
                 onClick={() =>
                   setShowPassword((current) => !current)
                 }
                 aria-label={
                   showPassword
                     ? "Ocultar senha"
                     : "Mostrar senha"
                 }
                 title={
                   showPassword
                     ? "Ocultar senha"
                     : "Mostrar senha"
                 }
                 style={{
                   position: "absolute",
                   right: 10,
                   top: "50%",
                   transform: "translateY(-50%)",
                   width: 36,
                   height: 36,
                   display: "grid",
                   placeItems: "center",
                   border: 0,
                   borderRadius: 10,
                   background: "transparent",
                   color: "#c8d5e9",
                   fontSize: 20,
                   cursor: "pointer",
                   padding: 0,
                 }}
               >
                 {showPassword ? "🙈" : "👁️"}
               </button>
             </div>

             <span className="muted" style={{ fontSize: 12 }}>
               Mínimo de 6 caracteres.
             </span>
           </label>

           <label
             style={{
               display: "flex",
               alignItems: "flex-start",
               gap: 10,
             }}
           >
             <input
               type="checkbox"
               checked={aceiteTermos}
               onChange={(event) => setAceiteTermos(event.target.checked)}
               required
               style={{
                 width: 18,
                 height: 18,
                 marginTop: 3,
                 flex: "0 0 auto",
               }}
             />
             <span>
               <strong>Li e aceito os Termos de Uso e a Política de Privacidade.</strong>
               <br />
               <span className="muted">
                 <a className="link" href={routes.termos} target="_blank" rel="noreferrer">Termos de Uso</a>
                 {" • "}
                 <a className="link" href={routes.privacidade} target="_blank" rel="noreferrer">Política de Privacidade</a>
               </span>
             </span>
           </label>

           <label
             style={{
               display: "flex",
               alignItems: "flex-start",
               gap: 10,
             }}
           >
             <input
               type="checkbox"
               checked={consentimentoPesquisa}
               onChange={(event) =>
                 setConsentimentoPesquisa(
                   event.target.checked
                 )
               }
               style={{
                 width: 18,
                 height: 18,
                 marginTop: 3,
                 flex: "0 0 auto",
               }}
             />

             <span>
               <strong>
                 Quero contribuir com pesquisas e indicadores sociais.
               </strong>
               <br />
               <span className="muted">
                 Autorizo o Real Me a utilizar meus dados
                 em análises estatísticas agregadas e
                 anonimizadas para estudos sobre experiências,
                 sentimentos e necessidades da população.
                 Minha identidade não será exibida nesses
                 relatórios. Esta autorização é opcional e
                 poderá ser revogada.
               </span>
             </span>
           </label>

           <div className="notice">
             <strong>Importante:</strong>{" "}
             nome, data de nascimento, CEP, bairro, cidade e
             estado são dados privados de cadastro. Outros
             usuários continuarão vendo apenas as informações
             que você escolher compartilhar no DeepMatch.
           </div>

           {message && (
             <div
               className="notice"
               style={
                 message.startsWith("Cadastro realizado.")
                   ? {
                       color: "#ff6b81",
                       borderColor: "rgba(255, 107, 129, .45)",
                       background: "rgba(255, 107, 129, .10)",
                       fontWeight: 800,
                     }
                   : undefined
               }
             >
               {message}
             </div>
           )}

           <button
             className="primary"
             disabled={busy || cepBusy}
           >
             {busy
               ? "Criando conta..."
               : "Criar minha conta"}
           </button>
         </form>

         <button
           className="link"
           onClick={() =>
             navigate(routes.login)
           }
         >
           Já tenho conta
         </button>
       </div>
     </section>
   )
 }

 
 function HomeUsuario() {
   const cards = [
     [
       "DeepMatch",
       "Compartilhe o que está vivendo e encontre alguém com experiência semelhante.",
       routes.relato,
     ],
     [
       "Meus Matches",
       "Acompanhe seus DeepMatches, aceites e conexões.",
       routes.matches,
     ],
     [
       "Conversar com IA",
       "Organize seus pensamentos em uma sessão privada.",
       routes.ia,
     ],
     [
       "Profissionais",
       "Encontre profissionais para atendimento.",
       routes.profissionais,
     ],
     [
       "Meus Atendimentos",
       "Acompanhe solicitações, aceites e atendimentos concluídos.",
       routes.atendimentos,
     ],
     [
       "Biblioteca",
       "Acesse materiais gratuitos e premium.",
       routes.biblioteca,
     ],
     [
       "Planos",
       "Veja seu plano atual e conheça o Premium.",
       routes.planos,
     ],
     [
       "Meu Perfil",
       "Acesse seus dados e preferências.",
       routes.perfil,
     ],
   ]
 
   return (
     <>
       <section className="hero">
         <div className="eyebrow">REAL ME</div>
         <h1>Um lugar para ser compreendido.</h1>
         <p>
           Conexão humana, IA de apoio, profissionais e conteúdos em uma só experiência.
         </p>
       </section>
 
       <section className="grid">
         {cards.map(([title, description, route]) => (
           <article className="card" key={title}>
             <h3>{title}</h3>
             <p>{description}</p>
             <button
               className="primary small"
               onClick={() => navigate(route)}
             >
               Abrir
             </button>
           </article>
         ))}
       </section>
     </>
   )
 }
 
 function HomeProfissional() {
   const cards = [
     [
       "Painel Profissional",
       "Veja novas solicitações, aceite atendimentos e acompanhe seus serviços.",
       routes.painelProfissional,
     ],
     [
       "Minha Conta",
       "Consulte os dados da sua conta Real Me.",
       routes.perfil,
     ],
   ]
 
   return (
     <>
       <section className="hero">
         <div className="eyebrow">ÁREA PROFISSIONAL</div>
         <h1>Seu espaço de atendimento no Real Me.</h1>
         <p>
           Gerencie solicitações e acompanhe os atendimentos recebidos pela plataforma.
         </p>
       </section>
 
       <section className="grid">
         {cards.map(([title, description, route]) => (
           <article className="card" key={title}>
             <h3>{title}</h3>
             <p>{description}</p>
             <button
               className="primary small"
               onClick={() => navigate(route)}
             >
               Abrir
             </button>
           </article>
         ))}
       </section>
     </>
   )
 }
 
 function HomeAdmin() {
   return (
     <>
       <section className="hero">
         <div className="eyebrow">ADMINISTRAÇÃO</div>
         <h1>Painel de gestão do Real Me.</h1>
         <p>
           Revise profissionais, avaliações e atividades administrativas da plataforma.
         </p>
       </section>
 
       <section className="grid">
         <article className="card">
           <h3>Admin</h3>
           <p>
             Analise cadastros profissionais e outras pendências administrativas.
           </p>
           <button
             className="primary small"
             onClick={() => navigate(routes.admin)}
           >
             Abrir
           </button>
         </article>
 
         <article className="card">
           <h3>Minha Conta</h3>
           <p>Consulte os dados da sua conta administrativa.</p>
           <button
             className="primary small"
             onClick={() => navigate(routes.perfil)}
           >
             Abrir
           </button>
         </article>
       </section>
     </>
   )
 }
 
 function Home({ access }) {
   if (access?.loading) {
     return (
       <div className="notice">
         Carregando sua área...
       </div>
     )
   }
 
   if (access?.isAdmin) {
     return <HomeAdmin />
   }
 
   if (access?.isProfessional) {
     return <HomeProfissional />
   }
 
   return <HomeUsuario />
 }
 
 
 function NovoRelato() {
   const [relato, setRelato] = useState("")
   const [apelido, setApelido] = useState("")
   const [anonimo, setAnonimo] = useState(true)
   const [consentimento, setConsentimento] = useState(false)
   const [faseExperiencia, setFaseExperiencia] = useState("estou_passando_agora")
   const [intencoesConexao, setIntencoesConexao] = useState(["so_quero_desabafar"])
   const [disponibilidadeOuvir, setDisponibilidadeOuvir] = useState(false)
   const [publicarMural, setPublicarMural] = useState(false)
   const [status, setStatus] = useState("")
   const [result, setResult] = useState(null)
   const [busy, setBusy] = useState(false)
   const [acceptBusy, setAcceptBusy] = useState(false)

   const intencoes = [
     ["so_quero_desabafar", "Só quero desabafar"],
     ["quero_alguem_vivendo_parecido", "Quero alguém vivendo algo parecido"],
     ["quero_falar_com_quem_ja_passou", "Quero conversar com alguém que já passou por isso"],
     ["quero_ouvir_outra_perspectiva", "Quero ouvir outra perspectiva"],
     ["quero_comemorar_com_alguem", "Quero comemorar com alguém"],
     ["quero_ajudar_alguem", "Quero ajudar alguém"],
   ]

   function toggleIntencao(value) {
     setIntencoesConexao((current) =>
       current.includes(value)
         ? current.filter((item) => item !== value)
         : [...current, value]
     )
   }

   async function submit(event) {
     event.preventDefault()

     if (relato.trim().length < 20) {
       setStatus("Seu relato precisa ter pelo menos 20 caracteres.")
       return
     }

     if (!consentimento) {
       setStatus("Confirme o consentimento para continuar.")
       return
     }

     if (intencoesConexao.length === 0) {
       setStatus("Escolha pelo menos uma opção sobre o que você gostaria agora.")
       return
     }

     if (publicarMural && !anonimo) {
       setStatus("Para publicar no mural público, mantenha o relato anônimo.")
       return
     }

     try {
       setBusy(true)
       setResult(null)
       setStatus("Enviando relato...")

       const created = await callEdgeFunction("criar-relato", {
         relato: relato.trim(),
         apelido: apelido.trim(),
         anonimo,
         consentimento,
         fase_experiencia: faseExperiencia,
         intencoes_conexao: intencoesConexao,
         disponibilidade_ouvir: disponibilidadeOuvir,
         publicar_mural: publicarMural,
       })

       if (!created?.id) {
         throw new Error("O backend não retornou o id do relato.")
       }

       setStatus("Analisando sua experiência...")

       const processed = await callEdgeFunction("processar-deepmatch", {
         id: created.id,
       })

       setResult(processed)
       setStatus(
         processed?.found
           ? "Encontramos um DeepMatch."
           : processed?.mensagem ||
             "Ainda não encontramos um DeepMatch compatível."
       )
     } catch (error) {
       setStatus(
         error?.data?.error ||
         error?.message ||
         "Não foi possível processar o relato."
       )
     } finally {
       setBusy(false)
     }
   }

   async function aceitar(matchId) {
     if (!matchId) {
       setStatus("Match inválido.")
       return
     }

     try {
       setAcceptBusy(true)
       const data = await callEdgeFunction("aceitar-match-auth", {
         match_id: matchId,
       })
       setStatus(data?.mensagem || "Aceite registrado.")
     } catch (error) {
       setStatus(
         error?.data?.error ||
         error?.message ||
         "Não foi possível registrar seu aceite."
       )
     } finally {
       setAcceptBusy(false)
     }
   }

   return (
     <section className="panel">
       <div className="eyebrow">DEEPMATCH</div>
       <h1>O que você está vivendo?</h1>
       <p className="muted">
         Pode ser algo difícil, uma conquista, um recomeço,
         uma dúvida ou simplesmente algo que você gostaria de compartilhar.
       </p>

       <form className="form" onSubmit={submit}>
         <label>
           Relato
           <textarea
             rows="8"
             maxLength="5000"
             value={relato}
             onChange={(event) => setRelato(event.target.value)}
             placeholder="Conte com suas próprias palavras..."
           />
         </label>

         <div className="counter">{relato.length}/5000</div>

         <label>
           Qual opção melhor descreve seu momento?
           <select
             value={faseExperiencia}
             onChange={(event) => setFaseExperiencia(event.target.value)}
           >
             <option value="estou_passando_agora">Estou passando por isso agora</option>
             <option value="ja_passei_por_isso">Já passei por isso</option>
             <option value="estou_recomecando">Estou recomeçando</option>
             <option value="conquista">Quero compartilhar uma conquista</option>
             <option value="quero_compartilhar_aprendizado">Quero compartilhar o que aprendi</option>
           </select>
         </label>

         <div>
           <strong>O que você gostaria agora?</strong>
           <p className="muted">Você pode escolher mais de uma opção.</p>

           <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
             {intencoes.map(([value, label]) => (
               <label className="check" key={value}>
                 <input
                   type="checkbox"
                   checked={intencoesConexao.includes(value)}
                   onChange={() => toggleIntencao(value)}
                 />
                 {label}
               </label>
             ))}
           </div>
         </div>

         <label className="check">
           <input
             type="checkbox"
             checked={disponibilidadeOuvir}
             onChange={(event) => setDisponibilidadeOuvir(event.target.checked)}
           />
           Hoje também estou disponível para ouvir alguém.
         </label>

         <label>
           Apelido opcional
           <input
             value={apelido}
             onChange={(event) => setApelido(event.target.value)}
           />
         </label>

         <label className="check">
           <input
             type="checkbox"
             checked={anonimo}
             onChange={(event) => {
               const checked = event.target.checked
               setAnonimo(checked)
               if (!checked) setPublicarMural(false)
             }}
           />
           Permanecer anônimo
         </label>

         <div className="card">
           <div className="eyebrow">MURAL PÚBLICO</div>
           <label className="check">
             <input
               type="checkbox"
               checked={publicarMural}
               disabled={!anonimo}
               onChange={(event) => setPublicarMural(event.target.checked)}
             />
             Quero compartilhar este relato anonimamente no mural público do Real Me.
           </label>
           <p className="muted">
             Esta autorização é separada do DeepMatch. Nome, e-mail,
             CEP, cidade e outros dados privados não serão exibidos.
           </p>
         </div>

         <label className="check">
           <input
             type="checkbox"
             checked={consentimento}
             onChange={(event) => setConsentimento(event.target.checked)}
           />
           Autorizo o uso do relato para encontrar experiências semelhantes.
         </label>

         <button className="primary" disabled={busy}>
           {busy ? "Processando..." : "Encontrar meu DeepMatch"}
         </button>
       </form>

       {status && <div className="notice">{status}</div>}

       {result?.found && result?.match && (
         <article className="match-card">
           <div className="score">{result.match.compatibilidade ?? "-"}%</div>
           <h3>{result.match.nivel || "DeepMatch encontrado"}</h3>
           {result.match.motivo && <p>{result.match.motivo}</p>}

           <div className="chips">
             {(Array.isArray(result.match.pontos_comuns)
               ? result.match.pontos_comuns
               : []
             ).map((item, index) => (
               <span key={`${result.match.id || "match"}-${index}`}>{item}</span>
             ))}
           </div>

           <button
             className="primary"
             disabled={acceptBusy}
             onClick={() => aceitar(result.match.id)}
           >
             {acceptBusy ? "Registrando..." : "Quero me conectar"}
           </button>
         </article>
       )}
     </section>
   )
 }

 function MeusMatches() {
   const [matches, setMatches] = useState([])
   const [currentUserId, setCurrentUserId] = useState(null)
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
   const [busyId, setBusyId] = useState(null)
 
   async function carregarMatches() {
     try {
       setLoading(true)
       setNotice("")
 
       const {
         data: { user },
         error: userError,
       } = await supabase.auth.getUser()
 
       if (userError || !user) {
         setNotice("Sua sessão expirou. Entre novamente.")
         setMatches([])
         return
       }
 
       setCurrentUserId(user.id)
 
       const { data, error } = await supabase
         .from("matches")
         .select(`
           id,
           created_at,
           compatibilidade,
           nivel,
           motivo,
           pontos_comuns,
           mensagem_conexao,
           status,
           aceite_1,
           aceite_2,
           usuario_1_id,
           usuario_2_id
         `)
         .or(`usuario_1_id.eq.${user.id},usuario_2_id.eq.${user.id}`)
         .order("created_at", { ascending: false })
 
       if (error) {
         setMatches([])
         setNotice(
           "A página abriu corretamente, mas o banco bloqueou a listagem direta dos matches. " +
           "Precisaremos usar uma Edge Function de listagem para respeitar as políticas de segurança."
         )
         console.error("Erro ao listar matches:", error)
         return
       }
 
       setMatches(Array.isArray(data) ? data : [])
     } catch (error) {
       console.error(error)
       setMatches([])
       setNotice("Não foi possível carregar seus DeepMatches agora.")
     } finally {
       setLoading(false)
     }
   }
 
   useEffect(() => {
     void carregarMatches()
   }, [])
 
   function meuLado(match) {
     if (!currentUserId) return null
     if (match.usuario_1_id === currentUserId) return 1
     if (match.usuario_2_id === currentUserId) return 2
     return null
   }
 
   const pendentes = useMemo(
     () =>
       matches.filter((match) => {
         if (match.status === "conectado") return false
         const lado = meuLado(match)
         if (lado === 1) return match.aceite_1 !== true
         if (lado === 2) return match.aceite_2 !== true
         return false
       }),
     [matches, currentUserId]
   )
 
   const aguardando = useMemo(
     () =>
       matches.filter((match) => {
         if (match.status === "conectado") return false
         const lado = meuLado(match)
         if (lado === 1) return match.aceite_1 === true && match.aceite_2 !== true
         if (lado === 2) return match.aceite_2 === true && match.aceite_1 !== true
         return false
       }),
     [matches, currentUserId]
   )
 
   const conectados = useMemo(
     () => matches.filter((match) => match.status === "conectado"),
     [matches]
   )
 
   async function aceitar(matchId) {
     try {
       setBusyId(matchId)
       setNotice("")
 
       const data = await callEdgeFunction("aceitar-match-auth", {
         match_id: matchId,
       })
 
       setNotice(data?.mensagem || "Aceite registrado.")
       await carregarMatches()
     } catch (error) {
       setNotice(error?.data?.error || error?.message || "Não foi possível registrar seu aceite.")
     } finally {
       setBusyId(null)
     }
   }
 
   function MatchCard({ match, tipo }) {
     const pontos = Array.isArray(match.pontos_comuns) ? match.pontos_comuns : []
 
     return (
       <article className="match-card">
         <div className="score">{match.compatibilidade ?? "-"}%</div>
         <h3>{match.nivel || "DeepMatch"}</h3>
         {match.motivo && <p>{match.motivo}</p>}
 
         {pontos.length > 0 && (
           <div className="chips">
             {pontos.slice(0, 5).map((ponto, index) => (
               <span key={`${match.id}-${index}`}>{ponto}</span>
             ))}
           </div>
         )}
 
         {tipo === "pendente" && (
           <button
             className="primary"
             disabled={busyId === match.id}
             onClick={() => aceitar(match.id)}
           >
             {busyId === match.id ? "Registrando..." : "Aceitar conexão"}
           </button>
         )}
 
         {tipo === "aguardando" && (
           <div className="notice">
             Seu aceite foi registrado. Aguardando a outra pessoa.
           </div>
         )}
 
         {tipo === "conectado" && <div className="notice">Conexão liberada.</div>}
       </article>
     )
   }
 
   function Secao({ titulo, itens, tipo, vazio }) {
     return (
       <section style={{ marginTop: 28 }}>
         <h2>{titulo}</h2>
         {itens.length === 0 ? (
           <p className="muted">{vazio}</p>
         ) : (
           <div className="grid">
             {itens.map((match) => (
               <MatchCard key={match.id} match={match} tipo={tipo} />
             ))}
           </div>
         )}
       </section>
     )
   }
 
   return (
     <section className="panel">
       <div className="eyebrow">DEEPMATCH</div>
       <h1>Meus DeepMatches</h1>
       <p className="muted">Acompanhe seus matches, aceites e conexões liberadas.</p>
 
       {notice && <div className="notice">{notice}</div>}
 
       {loading ? (
         <div className="notice">Carregando seus DeepMatches...</div>
       ) : matches.length === 0 ? (
         !notice && <div className="notice">Você ainda não possui DeepMatches.</div>
       ) : (
         <>
           <Secao
             titulo={`Pendentes (${pendentes.length})`}
             itens={pendentes}
             tipo="pendente"
             vazio="Nenhum DeepMatch aguardando seu aceite."
           />
           <Secao
             titulo={`Aguardando resposta (${aguardando.length})`}
             itens={aguardando}
             tipo="aguardando"
             vazio="Nenhuma conexão aguardando a outra pessoa."
           />
           <Secao
             titulo={`Conectados (${conectados.length})`}
             itens={conectados}
             tipo="conectado"
             vazio="Nenhuma conexão liberada ainda."
           />
         </>
       )}
     </section>
   )
 }
 
 function IA() {
   const [sessionId, setSessionId] = useState(null)
   const [messages, setMessages] = useState([])
   const [input, setInput] = useState("")
   const [notice, setNotice] = useState("")
   const [busy, setBusy] = useState(false)
   const [planLoading, setPlanLoading] = useState(true)
   const [plan, setPlan] = useState(null)
 
   async function carregarPlano() {
     try {
       setPlanLoading(true)
 
       const data = await callEdgeFunction(
         "obter-plano-ia",
         {}
       )
 
       setPlan(data)
     } catch (error) {
       console.error(
         "Não foi possível carregar plano IA:",
         error
       )
     } finally {
       setPlanLoading(false)
     }
   }
 
   useEffect(() => {
     void carregarPlano()
   }, [])
 
   async function iniciar() {
     try {
       setBusy(true)
       setNotice("")
 
       const data = await callEdgeFunction(
         "iniciar-sessao-ia",
         {}
       )
 
       const id = data?.sessao?.id
 
       if (!id) {
         setNotice(
           data?.mensagem ||
             "Não foi possível iniciar a sessão."
         )
         return
       }
 
       setSessionId(id)
 
       setPlan((current) => ({
         ...(current || {}),
         plano:
           data?.plano ||
           current?.plano ||
           "free",
         premium:
           data?.premium === true ||
           current?.premium === true,
         limite_semanal:
           data?.limite_semanal ??
           current?.limite_semanal,
         usado:
           data?.usado ??
           current?.usado,
         restante:
           data?.restante ??
           current?.restante,
         permitido: true,
       }))
 
       setNotice(
         data?.mensagem ||
           "Sessão iniciada."
       )
     } catch (error) {
       if (
         error?.status === 429 ||
         error?.data?.limite_atingido === true
       ) {
         setPlan((current) => ({
           ...(current || {}),
           plano:
             error?.data?.plano ||
             current?.plano ||
             "free",
           limite_semanal:
             error?.data?.limite_semanal ??
             current?.limite_semanal ??
             3,
           usado:
             error?.data?.usado ??
             current?.usado ??
             3,
           restante: 0,
           permitido: false,
         }))
 
         setNotice(
           error?.data?.mensagem ||
             "Você atingiu o limite semanal da conta Free."
         )
       } else {
         setNotice(
           error?.data?.error ||
             error?.message ||
             "Não foi possível iniciar a IA."
         )
       }
     } finally {
       setBusy(false)
     }
   }
 
   async function enviar(event) {
     event.preventDefault()
 
     if (
       !sessionId ||
       !input.trim() ||
       busy
     ) {
       return
     }
 
     const messageText =
       input.trim()
 
     setMessages((items) => [
       ...items,
       {
         role: "user",
         text: messageText,
       },
     ])
 
     setInput("")
     setBusy(true)
 
     try {
       const data = await callEdgeFunction(
         "conversar-ia",
         {
           session_id:
             sessionId,
           mensagem:
             messageText,
         }
       )
 
       if (data?.resposta) {
         setMessages((items) => [
           ...items,
           {
             role: "assistant",
             text: data.resposta,
           },
         ])
       } else {
         setNotice(
           "A IA não retornou uma resposta válida."
         )
       }
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível enviar a mensagem."
       )
     } finally {
       setBusy(false)
     }
   }
 
   async function finalizar() {
     if (!sessionId) return
 
     try {
       setBusy(true)
 
       const data = await callEdgeFunction(
         "finalizar-sessao-ia",
         {
           session_id:
             sessionId,
         }
       )
 
       setNotice(
         `Sessão finalizada. Tema: ${
           data?.sessao?.tema || "-"
         } • Resumo: ${
           data?.sessao?.resumo || "-"
         }`
       )
 
       setSessionId(null)
       setMessages([])
 
       await carregarPlano()
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível finalizar a sessão."
       )
     } finally {
       setBusy(false)
     }
   }
 
   const isPremium =
     plan?.premium === true ||
     plan?.plano === "premium"
 
   const limitReached =
     !isPremium &&
     plan?.permitido === false
 
   return (
     <section className="panel">
       <div className="eyebrow">IA REAL ME</div>
       <h1>Conversar com a IA</h1>
 
       <p className="muted">
         A IA não substitui atendimento médico, psicológico
         ou serviços de emergência.
       </p>
 
       <div
         className="card"
         style={{
           marginTop: 18,
           marginBottom: 18,
         }}
       >
         <div className="eyebrow">
           {isPremium
             ? "PLANO PREMIUM"
             : "PLANO FREE"}
         </div>
 
         {planLoading ? (
           <p className="muted">
             Carregando seu plano...
           </p>
         ) : isPremium ? (
           <>
             <h3>IA sem limite semanal</h3>
             <p>
               Sua conta Premium possui acesso ampliado às
               sessões de IA.
             </p>
           </>
         ) : (
           <>
             <h3>
               {Number(plan?.restante ?? 3)} de{" "}
               {Number(plan?.limite_semanal ?? 3)} sessões restantes
             </h3>
 
             <p>
               Você utilizou{" "}
               <strong>
                 {Number(plan?.usado || 0)}
               </strong>{" "}
               sessão(ões) nesta semana.
             </p>
 
             <div
               style={{
                 height: 8,
                 borderRadius: 999,
                 overflow: "hidden",
                 background:
                   "rgba(255,255,255,.08)",
                 marginTop: 12,
               }}
             >
               <div
                 style={{
                   height: "100%",
                   width: `${Math.min(
                     100,
                     (Number(plan?.usado || 0) /
                       Math.max(
                         Number(plan?.limite_semanal || 3),
                         1
                       )) *
                       100
                   )}%`,
                   background:
                     "linear-gradient(90deg,#40d9ff,#7a6cff)",
                 }}
               />
             </div>
           </>
         )}
       </div>
 
       {!sessionId && !limitReached && (
         <button
           className="primary"
           onClick={iniciar}
           disabled={busy || planLoading}
         >
           {busy
             ? "Iniciando..."
             : "Iniciar sessão"}
         </button>
       )}
 
       {!sessionId && limitReached && (
         <div className="card">
           <div className="eyebrow">
             LIMITE SEMANAL ATINGIDO
           </div>
 
           <h3>
             Continue com o Premium
           </h3>
 
           <p>
             A conta Free oferece 3 sessões de IA por semana.
             O Premium remove esse limite semanal.
           </p>
 
           <button
             className="primary"
             onClick={() =>
               navigate(routes.planos)
             }
           >
             Conhecer Premium
           </button>
         </div>
       )}
 
       {notice && (
         <div
           className="notice"
           style={{ marginTop: 14 }}
         >
           {notice}
         </div>
       )}
 
       {sessionId && (
         <>
           <div className="chat">
             {messages.map(
               (message, index) => (
                 <div
                   key={index}
                   className={`bubble ${message.role}`}
                 >
                   {message.text}
                 </div>
               )
             )}
           </div>
 
           <form
             className="chat-form"
             onSubmit={enviar}
           >
             <input
               value={input}
               onChange={(event) =>
                 setInput(
                   event.target.value
                 )
               }
               placeholder="Digite sua mensagem..."
             />
 
             <button
               className="primary"
               disabled={busy}
             >
               {busy
                 ? "Enviando..."
                 : "Enviar"}
             </button>
           </form>
 
           <button
             className="ghost"
             onClick={finalizar}
             disabled={busy}
           >
             Finalizar sessão
           </button>
         </>
       )}
     </section>
   )
 }
 
 
 function Planos({ session }) {
   const [plan, setPlan] = useState(null)
   const [loading, setLoading] = useState(
     Boolean(session)
   )
   const [notice, setNotice] = useState("")
   const [checkoutBusy, setCheckoutBusy] = useState("")
 
 
   useEffect(() => {
     if (!session) {
       setLoading(false)
       return
     }
 
     callEdgeFunction(
       "obter-plano-ia",
       {}
     )
       .then(setPlan)
       .catch((error) => {
         setNotice(
           error?.data?.error ||
             error?.message ||
             "Não foi possível carregar seu plano."
         )
       })
       .finally(() => {
         setLoading(false)
       })
   }, [session?.user?.id])
 
   const isPremium =
     plan?.premium === true ||
     plan?.plano === "premium"
 
   async function assinarPremium(ciclo) {
     if (!session) {
       sessionStorage.setItem(
         "realme_after_login",
         routes.planos
       )
       navigate(routes.cadastro)
       return
     }
 
     try {
       setCheckoutBusy(ciclo)
       setNotice("")
 
       const data = await callEdgeFunction(
         "criar-assinatura-premium",
         { ciclo }
       )
 
       if (!data?.checkout_url) {
         throw new Error(
           "O Mercado Pago não retornou a página de assinatura."
         )
       }
 
       window.location.href = data.checkout_url
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível abrir a assinatura Premium."
       )
     } finally {
       setCheckoutBusy("")
     }
   }
 
   return (
     <section className="panel">
       <div className="eyebrow">
         PLANOS REAL ME
       </div>
 
       <h1>
         Escolha como quer usar o Real Me
       </h1>
 
       <p className="muted">
         Comece gratuitamente e faça upgrade quando precisar
         de acesso mais frequente à IA.
       </p>
 
       {loading && (
         <div className="notice">
           Carregando seu plano...
         </div>
       )}
 
       {notice && (
         <div className="notice">
           {notice}
         </div>
       )}
 
       {session && !loading && (
         <div
           className="notice"
           style={{ marginTop: 14 }}
         >
           Seu plano atual:{" "}
           <strong>
             {isPremium
               ? "Premium"
               : "Free"}
           </strong>
           {!isPremium &&
             ` • ${Number(
               plan?.restante ?? 3
             )} sessão(ões) de IA restante(s) nesta semana`}
         </div>
       )}
 
       <div
         className="grid"
         style={{ marginTop: 20 }}
       >
         <article className="card">
           <div className="eyebrow">
             FREE
           </div>
           <h2>R$ 0</h2>
           <p>
             <strong>
               3 sessões de IA por semana
             </strong>
           </p>
           <p>DeepMatch e Meus Matches</p>
           <p>Acesso aos profissionais</p>
           <p>Chat Seguro de atendimento</p>
           <p>Biblioteca gratuita</p>
 
           <button
             className={
               !session || !isPremium
                 ? "ghost"
                 : "ghost"
             }
             disabled={
               Boolean(session) &&
               !isPremium
             }
             onClick={() =>
               session
                 ? navigate(routes.home)
                 : navigate(routes.cadastro)
             }
           >
             {session && !isPremium
               ? "Seu plano atual"
               : "Usar Free"}
           </button>
         </article>
 
         <article className="card">
           <div className="eyebrow">
             PREMIUM
           </div>
 
           <h2>R$ 29,90/mês</h2>
 
           <p>
             <strong>
               Sessões de IA ilimitadas
             </strong>
           </p>
           <p>
             Todos os recursos da conta Free
           </p>
           <p>
             Acesso ampliado à IA durante toda a semana
           </p>
           <p>
             Ideal para uso frequente
           </p>
           <p className="muted">
             Plano anual: R$ 299/ano.
           </p>
 
           {isPremium ? (
             <button
               className="ghost"
               disabled
             >
               Seu plano atual
             </button>
           ) : (
             <div
               style={{
                 display: "flex",
                 gap: 10,
                 flexWrap: "wrap",
               }}
             >
               <button
                 className="primary"
                 disabled={Boolean(checkoutBusy)}
                 onClick={() =>
                   assinarPremium("mensal")
                 }
               >
                 {checkoutBusy === "mensal"
                   ? "Abrindo Mercado Pago..."
                   : "Assinar mensal • R$ 29,90"}
               </button>
 
               <button
                 className="ghost"
                 disabled={Boolean(checkoutBusy)}
                 onClick={() =>
                   assinarPremium("anual")
                 }
               >
                 {checkoutBusy === "anual"
                   ? "Abrindo Mercado Pago..."
                   : "Assinar anual • R$ 299"}
               </button>
             </div>
           )}
         </article>
       </div>
     </section>
   )
 }
 
 
 function Biblioteca() {
   const [items, setItems] = useState([])
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
 
   useEffect(() => {
     let active = true
 
     callEdgeFunction("listar-biblioteca", {})
       .then((data) => {
         if (!active) return
         const list = data?.items || data?.materiais || data?.biblioteca || []
         setItems(Array.isArray(list) ? list : [])
       })
       .catch((error) => {
         if (!active) return
         setNotice(error?.data?.error || error?.message || "Não foi possível carregar a biblioteca.")
       })
       .finally(() => {
         if (active) setLoading(false)
       })
 
     return () => {
       active = false
     }
   }, [])
 
   async function action(item) {
     try {
       setNotice("")
 
       if (item.gratuito) {
         const data = await callEdgeFunction("baixar-material", {
           item_id: item.id,
         })
 
         if (!data?.download_url) {
           throw new Error("O link de download não foi retornado.")
         }
 
         window.open(data.download_url, "_blank", "noopener,noreferrer")
         return
       }
 
       const compra = await callEdgeFunction("criar-compra-biblioteca", {
         item_id: item.id,
       })
 
       const compraId = compra?.compra?.id || compra?.compra_id
       if (!compraId) throw new Error("A compra não retornou um id válido.")
 
       const pagamento = await callEdgeFunction("criar-pagamento-mercadopago", {
         compra_id: compraId,
       })
 
       if (!pagamento?.checkout_url) {
         throw new Error("O Mercado Pago não retornou a URL de checkout.")
       }
 
       window.location.href = pagamento.checkout_url
     } catch (error) {
       setNotice(error?.data?.error || error?.message || "Não foi possível concluir esta ação.")
     }
   }
 
   return (
     <section className="panel">
       <div className="eyebrow">BIBLIOTECA</div>
       <h1>Biblioteca Real Me</h1>
 
       {notice && <div className="notice">{notice}</div>}
       {loading && <div className="notice">Carregando biblioteca...</div>}
 
       {!loading && items.length === 0 && !notice && (
         <div className="notice">Nenhum material disponível no momento.</div>
       )}
 
       <div className="grid">
         {items.map((item) => (
           <article className="card" key={item.id}>
             <h3>{item.titulo || "Material"}</h3>
             <p>{item.descricao || item.autor || ""}</p>
             <div className="price">
               {item.gratuito ? "GRÁTIS" : `R$ ${Number(item.preco || 0).toFixed(2)}`}
             </div>
             <button className="primary small" onClick={() => action(item)}>
               {item.gratuito ? "Baixar" : "Comprar"}
             </button>
           </article>
         ))}
       </div>
     </section>
   )
 }
 
 function Profissionais() {
   const [items, setItems] = useState([])
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
   const [busca, setBusca] = useState("")
 
   useEffect(() => {
     let active = true
 
     async function carregar() {
       try {
         const { data, error } = await supabase
           .from("professional_profiles")
           .select(`
             id,
             nome_completo,
             profissao,
             especialidade,
             registro_profissional,
             bio,
             atende_online,
             atende_presencial,
             valor_consulta,
             status_verificacao,
             aprovado,
             cidade_atendimento,
             estado_atendimento,
             categorias,
             anos_experiencia
           `)
           .eq("aprovado", true)
           .order("created_at", { ascending: false })
 
         if (error) throw error
         if (active) setItems(Array.isArray(data) ? data : [])
       } catch (error) {
         console.error(error)
         if (active) {
           setNotice(
             "A página abriu corretamente, mas a listagem pública de profissionais foi bloqueada pelo banco. " +
               "Se isso persistir, usaremos uma Edge Function pública de listagem."
           )
         }
       } finally {
         if (active) setLoading(false)
       }
     }
 
     void carregar()
     return () => {
       active = false
     }
   }, [])
 
   const filtrados = useMemo(() => {
     const termo = busca.trim().toLowerCase()
     if (!termo) return items
 
     return items.filter((item) =>
       [
         item.profissao,
         item.especialidade,
         item.cidade_atendimento,
         item.estado_atendimento,
       ]
         .filter(Boolean)
         .some((value) => String(value).toLowerCase().includes(termo))
     )
   }, [items, busca])
 
   return (
     <section className="panel">
       <div className="eyebrow">PROFISSIONAIS</div>
       <h1>Encontre um profissional</h1>

       <div className="notice" style={{ marginBottom: 18 }}>
         <strong>🚧 Atendimentos profissionais — Em breve.</strong>{" "}
         Estamos preparando esta área para conectar você a profissionais cadastrados e verificados.
         Nesta fase de pré-lançamento, você já pode conhecer os perfis, mas as solicitações de atendimento ainda não estão liberadas.
       </div>
 
       <div className="form">
         <label>
           Buscar
           <input
             value={busca}
             onChange={(event) => setBusca(event.target.value)}
             placeholder="Profissão, especialidade, cidade..."
           />
         </label>
       </div>
 
       {notice && <div className="notice">{notice}</div>}
       {loading && <div className="notice">Carregando profissionais...</div>}
 
       {!loading && filtrados.length === 0 && !notice && (
         <div className="notice">Nenhum profissional encontrado.</div>
       )}
 
       <div className="grid" style={{ marginTop: 20 }}>
         {filtrados.map((item) => (
           <article className="card" key={item.id}>
             <div className="eyebrow">
               {item.status_verificacao || (item.aprovado ? "VERIFICADO" : "")}
             </div>
             <h3>
               {cleanDbText(item.nome_completo) ||
                 cleanDbText(item.profissao) ||
                 "Profissional"}
             </h3>
 
             <p>
               <strong>{cleanDbText(item.profissao) || "Profissional"}</strong>
               {cleanDbText(item.especialidade)
                 ? ` • ${cleanDbText(item.especialidade)}`
                 : ""}
             </p>
 
             {cleanDbText(item.bio) && (
               <p>{cleanDbText(item.bio)}</p>
             )}
             {joinClean([item.cidade_atendimento, item.estado_atendimento]) && (
               <p className="muted">
                 {joinClean([item.cidade_atendimento, item.estado_atendimento])}
               </p>
             )}
             <div className="price">
               {item.valor_consulta != null
                 ? `R$ ${Number(item.valor_consulta).toFixed(2)}`
                 : "Valor a combinar"}
             </div>
             <button
               className="primary small"
               onClick={() => navigate(`${routes.profissional}?id=${encodeURIComponent(item.id)}`)}
             >
               Ver perfil
             </button>
           </article>
         ))}
       </div>
     </section>
   )
 }
 
 function ProfissionalDetalhe({ search }) {
   const params = useMemo(() => new URLSearchParams(search), [search])
   const id = params.get("id")
 
   const [profissional, setProfissional] = useState(null)
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
   const [mensagem, setMensagem] = useState("")
   const [modalidade, setModalidade] = useState("online")
   const [dataPreferida, setDataPreferida] = useState("")
   const [busy, setBusy] = useState(false)
   const [avaliacoes, setAvaliacoes] = useState([])
   const [serviceLimit, setServiceLimit] = useState(null)
   const [serviceLimitLoading, setServiceLimitLoading] = useState(true)
 
   useEffect(() => {
     let active = true
 
     async function carregar() {
       if (!id) {
         setNotice("Profissional não informado.")
         setLoading(false)
         return
       }
 
       try {
         const { data, error } = await supabase
           .from("professional_profiles")
           .select(`
             id,
             nome_completo,
             profissao,
             especialidade,
             registro_profissional,
             bio,
             atende_online,
             atende_presencial,
             valor_consulta,
             status_verificacao,
             aprovado,
             cidade_atendimento,
             estado_atendimento,
             categorias,
             publico_atendido,
             anos_experiencia,
             site_url
           `)
           .eq("id", id)
           .maybeSingle()
 
         if (error) throw error
         if (active) setProfissional(data || null)
 
         const { data: reviewsData, error: reviewsError } = await supabase
           .from("professional_reviews")
           .select("id, nota, comentario, created_at")
           .eq("profissional_id", id)
           .eq("publicada", true)
           .order("created_at", { ascending: false })
           .limit(20)
 
         if (!reviewsError && active) {
           setAvaliacoes(Array.isArray(reviewsData) ? reviewsData : [])
         }

         try {
           const limitData = await callEdgeFunction(
             "obter-limite-atendimentos",
             {}
           )

           if (active) {
             setServiceLimit(limitData)
           }
         } catch (limitError) {
           console.error(
             "Não foi possível carregar o limite de atendimentos:",
             limitError
           )
         } finally {
           if (active) {
             setServiceLimitLoading(false)
           }
         }
       } catch (error) {
         console.error(error)
         if (active) setNotice("Não foi possível carregar este perfil profissional.")
       } finally {
         if (active) {
           setLoading(false)
           setServiceLimitLoading(false)
         }
       }
     }
 
     void carregar()
     return () => {
       active = false
     }
   }, [id])
 
   useEffect(() => {
     if (!profissional) return
     if (profissional.atende_online) {
       setModalidade("online")
     } else if (profissional.atende_presencial) {
       setModalidade("presencial")
     }
   }, [profissional])
 
   async function solicitar(event) {
     event.preventDefault()
 
     if (!profissional?.id) {
       setNotice("Profissional inválido.")
       return
     }
 
     if (!mensagem.trim()) {
       setNotice("Escreva uma mensagem para o profissional.")
       return
     }
 
     try {
       setBusy(true)
       setNotice("")
 
       const body = {
         profissional_id: profissional.id,
         mensagem_usuario: mensagem.trim(),
         modalidade,
       }
 
       if (dataPreferida) body.data_preferida = dataPreferida
 
       const data = await callEdgeFunction("criar-solicitacao-servico", body)
       setNotice(data?.mensagem || "Solicitação enviada com sucesso.")
       setMensagem("")
       setDataPreferida("")

       try {
         const limitData = await callEdgeFunction(
           "obter-limite-atendimentos",
           {}
         )
         setServiceLimit(limitData)
       } catch (limitError) {
         console.error(limitError)
       }
       setTimeout(() => {
         window.scrollTo({ top: 0, behavior: "smooth" })
       }, 50)
     } catch (error) {
       if (
         error?.status === 429 ||
         error?.data?.limite_atingido === true
       ) {
         setServiceLimit((current) => ({
           ...(current || {}),
           permitido: false,
           plano: error?.data?.plano || "free",
           premium: error?.data?.premium === true,
           limite_mensal:
             error?.data?.limite_mensal ?? 1,
           usado_mes:
             error?.data?.usado_mes ?? 1,
           restante_mes: 0,
           proxima_liberacao:
             error?.data?.proxima_liberacao || null,
         }))

         setNotice(
           error?.data?.mensagem ||
             "Você já utilizou seu atendimento profissional do mês."
         )
       } else {
         setNotice(
           error?.data?.error ||
             error?.message ||
             "Não foi possível enviar a solicitação."
         )
       }
     } finally {
       setBusy(false)
     }
   }
 
   return (
     <section className="panel">
       <div className="eyebrow">PROFISSIONAL</div>
       <h1>
         {cleanDbText(profissional?.nome_completo) ||
           cleanDbText(profissional?.profissao) ||
           "Perfil profissional"}
       </h1>
 
       {notice && (
         <div className="notice">
           {notice}
           {notice.toLowerCase().includes("solicitação enviada") && (
             <div style={{ marginTop: 12 }}>
               <button
                 className="primary small"
                 onClick={() => navigate(routes.atendimentos)}
               >
                 Ver meus atendimentos
               </button>
             </div>
           )}
         </div>
       )}
       {loading && <div className="notice">Carregando perfil...</div>}
 
       {!loading && profissional && (
         <>
           <article className="card">
             <h3>
               {cleanDbText(profissional.profissao) || "Profissional"}
               {cleanDbText(profissional.especialidade)
                 ? ` • ${cleanDbText(profissional.especialidade)}`
                 : ""}
             </h3>
 
             {cleanDbText(profissional.registro_profissional) && (
               <p>
                 Registro profissional: {cleanDbText(profissional.registro_profissional)}
               </p>
             )}
 
             <p>
               {cleanDbText(profissional.bio) || "Perfil sem biografia cadastrada."}
             </p>
 
             {joinClean([
               profissional.cidade_atendimento,
               profissional.estado_atendimento,
             ]) && (
               <p className="muted">
                 {joinClean([
                   profissional.cidade_atendimento,
                   profissional.estado_atendimento,
                 ])}
               </p>
             )}
             <div className="chips">
               {profissional.atende_online && <span>Online</span>}
               {profissional.atende_presencial && <span>Presencial</span>}
               {profissional.anos_experiencia != null && (
                 <span>{profissional.anos_experiencia} anos de experiência</span>
               )}
             </div>
             <div className="price">
               {profissional.valor_consulta != null
                 ? `R$ ${Number(profissional.valor_consulta).toFixed(2)}`
                 : "Valor a combinar"}
             </div>
           </article>
 
           {avaliacoes.length > 0 && (
             <section style={{ marginTop: 24 }}>
               <div className="eyebrow">AVALIAÇÕES</div>
               <h2>
                 {(
                   avaliacoes.reduce((total, item) => total + Number(item.nota || 0), 0) /
                   avaliacoes.length
                 ).toFixed(1)} ★
               </h2>
               <p className="muted">
                 {avaliacoes.length} avaliação{avaliacoes.length === 1 ? "" : "ões"} publicada{avaliacoes.length === 1 ? "" : "s"}.
               </p>
 
               <div className="grid">
                 {avaliacoes.slice(0, 6).map((item) => (
                   <article className="card" key={item.id}>
                     <div style={{ fontSize: 22 }}>
                       {"★".repeat(Number(item.nota || 0))}
                       {"☆".repeat(Math.max(0, 5 - Number(item.nota || 0)))}
                     </div>
                     <p>{cleanDbText(item.comentario) || "Avaliação sem comentário."}</p>
                   </article>
                 ))}
               </div>
             </section>
           )}
           <div className="card" style={{ marginTop: 24 }}>
             <div className="eyebrow">ATENDIMENTOS PROFISSIONAIS</div>
             <h2>🚧 Em breve no Real Me</h2>
             <p>
               Estamos preparando a área de atendimentos para conectar você a profissionais cadastrados e verificados com segurança dentro da plataforma.
             </p>
             <p className="muted">
               Durante esta fase de pré-lançamento, os perfis podem ser consultados, mas o envio de solicitações e pagamentos de atendimento permanecem temporariamente indisponíveis.
             </p>
             <button className="ghost" type="button" disabled>
               🔒 Solicitar atendimento — Em breve
             </button>
           </div>
         </>
       )}
 
       {!loading && !profissional && !notice && (
         <div className="notice">Profissional não encontrado.</div>
       )}
     </section>
   )
 }
 
 function MeuPerfil({ session, access }) {
   const [profile, setProfile] = useState(null)
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
 
   useEffect(() => {
     let active = true
 
     async function carregar() {
       try {
         const userId = session?.user?.id
         if (!userId) return
 
         const { data, error } = await supabase
           .from("profiles")
           .select(`
             id,
             created_at,
             apelido,
             tipo_conta,
             avatar_url,
             cidade,
             estado,
             ativo,
             perfil_completo
           `)
           .eq("id", userId)
           .maybeSingle()
 
         if (error) throw error
         if (active) setProfile(data || null)
       } catch (error) {
         console.error(error)
         if (active) setNotice("Não foi possível carregar seu perfil.")
       } finally {
         if (active) setLoading(false)
       }
     }
 
     void carregar()
     return () => {
       active = false
     }
   }, [session?.user?.id])
 
   return (
     <section className="panel">
       <div className="eyebrow">MEU PERFIL</div>
       <h1>Minha conta</h1>
 
       {notice && <div className="notice">{notice}</div>}
       {loading && <div className="notice">Carregando perfil...</div>}
 
       {!loading && (
         <article className="card">
           <h3>
             {cleanDbText(profile?.apelido) ||
               cleanDbText(session?.user?.user_metadata?.nome) ||
               "Usuário"}
           </h3>
           <p>{session?.user?.email || ""}</p>
           <p className="muted">
             {joinClean([profile?.cidade, profile?.estado]) ||
               "Localização não informada"}
           </p>
           <div className="chips">
             <span>{profile?.tipo_conta || "usuário"}</span>
             <span>{profile?.ativo === false ? "inativo" : "ativo"}</span>
           </div>
 
 
         </article>
       )}
     </section>
   )
 }
 
 function CadastroProfissional({ session }) {
   const [form, setForm] = useState({
     nome_completo: "",
     telefone_whatsapp: "",
     profissao: "",
     especialidade: "",
     registro_profissional: "",
     bio: "",
     atende_online: true,
     atende_presencial: false,
     valor_consulta: "",
     cidade_atendimento: "",
     estado_atendimento: "",
     anos_experiencia: "",
   })
   const [notice, setNotice] = useState("")
   const [busy, setBusy] = useState(false)
   const [termoAceito, setTermoAceito] = useState(false)
 
   function setField(name, value) {
     setForm((current) => ({ ...current, [name]: value }))
   }
 
   async function submit(event) {
     event.preventDefault()
 
     if (!session?.user?.id) {
       setNotice("Sua sessão expirou.")
       return
     }
 
     if (!form.nome_completo.trim()) {
       setNotice("Informe seu nome completo.")
       return
     }
 
     if (!form.telefone_whatsapp.trim()) {
       setNotice("Informe seu telefone/WhatsApp para verificação administrativa.")
       return
     }
 
     if (!form.profissao.trim()) {
       setNotice("Informe sua profissão.")
       return
     }
 
     if (!form.atende_online && !form.atende_presencial) {
       setNotice(
         "Selecione pelo menos uma modalidade de atendimento."
       )
       return
     }

     if (!termoAceito) {
       setNotice(
         "Leia e aceite o Termo de Adesão do Profissional e a Política de Taxas para continuar."
       )
       return
     }
 
     try {
       setBusy(true)
       setNotice("")
 
       await callEdgeFunction(
         "registrar-termo-profissional",
         {
           aceito: true,
         }
       )

       const data = await callEdgeFunction(
         "cadastrar-profissional",
         {
           nome_completo: form.nome_completo.trim(),
           telefone_whatsapp: form.telefone_whatsapp.trim(),
           profissao: form.profissao.trim(),
           especialidade:
             form.especialidade.trim() || null,
           registro_profissional:
             form.registro_profissional.trim() || null,
           bio: form.bio.trim() || null,
           atende_online:
             Boolean(form.atende_online),
           atende_presencial:
             Boolean(form.atende_presencial),
           valor_consulta:
             form.valor_consulta
               ? Number(form.valor_consulta)
               : null,
           cidade_atendimento:
             form.cidade_atendimento.trim() || null,
           estado_atendimento:
             form.estado_atendimento.trim() || null,
           anos_experiencia:
             form.anos_experiencia
               ? Number(form.anos_experiencia)
               : null,
         }
       )
 
       setNotice(
         data?.mensagem ||
           "Cadastro profissional enviado para análise."
       )
     } catch (error) {
       console.error(error)
 
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível salvar o cadastro profissional."
       )
     } finally {
       setBusy(false)
     }
   }
 
   return (
     <section className="panel">
       <div className="eyebrow">PROFISSIONAL</div>
       <h1>Cadastro profissional</h1>
 
       {notice && <div className="notice">{notice}</div>}
 
       <form className="form" onSubmit={submit}>
         <div className="notice">
           Seu telefone/WhatsApp e o e-mail da conta são usados somente pela administração para verificação e contato. Eles não serão exibidos aos usuários.
         </div>
 
         <article
           className="card"
           style={{
             border: "1px solid rgba(236,72,153,.24)",
           }}
         >
           <div className="eyebrow">TERMO DE ADESÃO DO PROFISSIONAL</div>
           <h3>Ciência sobre funcionamento e taxa da plataforma</h3>

           <p className="muted">
             Ao atender pelo Real Me, o profissional utiliza a infraestrutura
             da plataforma para receber solicitações, manter o atendimento
             dentro do ambiente seguro e receber pagamentos processados pelo Real Me.
           </p>

           <p>
             <strong>Taxa atual do Real Me: 15% por atendimento pago.</strong>
           </p>

           <p className="muted">
             Exemplo: em um atendimento de R$ 150,00, a taxa da plataforma
             corresponde a R$ 22,50 e o valor destinado ao profissional é
             R$ 127,50, antes de eventuais obrigações tributárias próprias.
           </p>

           <p className="muted">
             O profissional continua responsável por sua atuação técnica,
             habilitações, registros profissionais e obrigações fiscais.
             O aceite fica registrado com data, versão do termo e percentual vigente.
           </p>

           <label className="check">
             <input
               type="checkbox"
               checked={termoAceito}
               onChange={(event) => setTermoAceito(event.target.checked)}
             />
             Li e aceito o Termo de Adesão do Profissional e estou ciente
             da taxa de 15% da plataforma sobre cada atendimento pago pelo Real Me.
           </label>
         </article>

         <label>
           Nome completo
           <input
             value={form.nome_completo}
             onChange={(event) => setField("nome_completo", event.target.value)}
             required
           />
         </label>
 
         <label>
           E-mail cadastrado
           <input
             type="email"
             value={session?.user?.email || ""}
             readOnly
             disabled
             title="O e-mail é o mesmo utilizado para entrar no Real Me."
           />
           <small className="muted">
             Este é o e-mail da sua conta Real Me e não pode ser alterado nesta ficha.
           </small>
         </label>
 
         <label>
           Telefone / WhatsApp
           <input
             type="tel"
             value={form.telefone_whatsapp}
             onChange={(event) => setField("telefone_whatsapp", event.target.value)}
             placeholder="(11) 99999-9999"
             required
           />
         </label>
 
         <label>
           Profissão
           <input
             value={form.profissao}
             onChange={(event) => setField("profissao", event.target.value)}
             required
           />
         </label>
 
         <label>
           Especialidade
           <input
             value={form.especialidade}
             onChange={(event) => setField("especialidade", event.target.value)}
           />
         </label>
 
         <label>
           Registro profissional
           <input
             value={form.registro_profissional}
             onChange={(event) => setField("registro_profissional", event.target.value)}
           />
         </label>
 
         <label>
           Bio
           <textarea
             rows="5"
             value={form.bio}
             onChange={(event) => setField("bio", event.target.value)}
           />
         </label>
 
         <label className="check">
           <input
             type="checkbox"
             checked={form.atende_online}
             onChange={(event) => setField("atende_online", event.target.checked)}
           />
           Atendimento online
         </label>
 
         <label className="check">
           <input
             type="checkbox"
             checked={form.atende_presencial}
             onChange={(event) => setField("atende_presencial", event.target.checked)}
           />
           Atendimento presencial
         </label>
 
         <label>
           Valor da consulta
           <input
             type="number"
             min="0"
             step="0.01"
             value={form.valor_consulta}
             onChange={(event) => setField("valor_consulta", event.target.value)}
           />
         </label>
 
         <label>
           Cidade de atendimento
           <input
             value={form.cidade_atendimento}
             onChange={(event) => setField("cidade_atendimento", event.target.value)}
           />
         </label>
 
         <label>
           Estado
           <input
             value={form.estado_atendimento}
             onChange={(event) => setField("estado_atendimento", event.target.value)}
           />
         </label>
 
         <label>
           Anos de experiência
           <input
             type="number"
             min="0"
             value={form.anos_experiencia}
             onChange={(event) => setField("anos_experiencia", event.target.value)}
           />
         </label>
 
         <button className="primary" disabled={busy}>
           {busy ? "Salvando..." : "Enviar para análise"}
         </button>
       </form>
     </section>
   )
 }
 
 
 function MeusAtendimentos({ session }) {
   const [requests, setRequests] = useState([])
   const [professionals, setProfessionals] = useState({})
   const [reviews, setReviews] = useState({})
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
   const [reviewDrafts, setReviewDrafts] = useState({})
   const [reviewBusyId, setReviewBusyId] = useState(null)
   const [paymentBusyId, setPaymentBusyId] = useState(null)
   const [paymentInfo, setPaymentInfo] = useState({})
 
   async function carregar() {
     const userId = session?.user?.id
 
     if (!userId) {
       setNotice("Sua sessão expirou. Entre novamente.")
       setLoading(false)
       return
     }
 
     try {
       setLoading(true)
       setNotice("")
 
       const { data, error } = await supabase
         .from("service_requests")
         .select(`
           id,
           created_at,
           usuario_id,
           profissional_id,
           status,
           mensagem_usuario,
           modalidade,
           data_preferida,
           valor_combinado,
           resposta_profissional,
           aceito_em,
           concluido_em
         `)
         .eq("usuario_id", userId)
         .order("created_at", { ascending: false })
 
       if (error) throw error
 
       const list = Array.isArray(data) ? data : []
       setRequests(list)
 
       const professionalIds = [
         ...new Set(list.map((item) => item.profissional_id).filter(Boolean)),
       ]
 
       if (professionalIds.length > 0) {
         const { data: professionalData } = await supabase
           .from("professional_profiles")
           .select("id, nome_completo, profissao, especialidade")
           .in("id", professionalIds)
 
         if (Array.isArray(professionalData)) {
           const map = {}
           professionalData.forEach((item) => {
             map[item.id] = item
           })
           setProfessionals(map)
         }
       }
 
       const requestIds = list.map((item) => item.id).filter(Boolean)
 
       if (requestIds.length > 0) {
         const { data: reviewData, error: reviewError } = await supabase
           .from("professional_reviews")
           .select("id, service_request_id, profissional_id, nota, comentario, publicada, created_at")
           .eq("usuario_id", userId)
           .in("service_request_id", requestIds)
 
         if (!reviewError && Array.isArray(reviewData)) {
           const map = {}
           reviewData.forEach((item) => {
             if (item.service_request_id) {
               map[item.service_request_id] = item
             }
           })
           setReviews(map)
         }
       }
     } catch (error) {
       console.error("Erro ao carregar atendimentos:", error)
       setRequests([])
       setNotice(
         "Não foi possível carregar seus atendimentos. Verifique as permissões da tabela service_requests."
       )
     } finally {
       setLoading(false)
     }
   }
 
   useEffect(() => {
     void carregar()
   }, [session?.user?.id])
 
   function statusInfo(status) {
     switch (status) {
       case "pendente":
         return ["Aguardando profissional", "Sua solicitação foi enviada e ainda aguarda o aceite do profissional."]
       case "aceita":
       case "confirmada":
         return ["Solicitação aceita", "O profissional aceitou seu pedido de atendimento."]
       case "em_atendimento":
         return ["Em atendimento", "Seu atendimento está em andamento."]
       case "concluida":
         return ["Atendimento concluído", "Este atendimento foi marcado como concluído."]
       case "cancelada":
         return ["Cancelado", "Esta solicitação foi cancelada."]
       case "recusada":
         return ["Recusado", "O profissional não aceitou esta solicitação."]
       default:
         return [status || "Solicitação", "Acompanhe aqui as atualizações do seu atendimento."]
     }
   }
 
   function formatDate(value) {
     if (!value) return ""
     const date = new Date(value)
     if (Number.isNaN(date.getTime())) return ""
     return date.toLocaleString("pt-BR", {
       dateStyle: "short",
       timeStyle: "short",
     })
   }
 
   function getDraft(requestId) {
     return reviewDrafts[requestId] || { nota: 5, comentario: "" }
   }
 
   function updateDraft(requestId, patch) {
     setReviewDrafts((current) => ({
       ...current,
       [requestId]: {
         ...getDraft(requestId),
         ...patch,
       },
     }))
   }
 
   async function avaliar(request) {
     const draft = getDraft(request.id)
     const nota = Number(draft.nota)
 
     if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
       setNotice("Escolha uma nota de 1 a 5 estrelas.")
       return
     }
 
     try {
       setReviewBusyId(request.id)
       setNotice("")
 
       const data = await callEdgeFunction("criar-avaliacao-profissional", {
         service_request_id: request.id,
         profissional_id: request.profissional_id,
         nota,
         comentario: draft.comentario.trim(),
       })
 
       setNotice(data?.mensagem || "Avaliação enviada com sucesso.")
       await carregar()
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível enviar sua avaliação."
       )
     } finally {
       setReviewBusyId(null)
     }
   }
 
   async function pagarAtendimento(request) {
     try {
       setPaymentBusyId(request.id)
       setNotice("")
 
       // 1. Garante o registro financeiro interno.
       const prepared = await callEdgeFunction(
         "preparar-pagamento-atendimento",
         {
           service_request_id:
             request.id,
         }
       )
 
       const payment =
         prepared?.pagamento
 
       if (!payment?.id) {
         throw new Error(
           "Não foi possível identificar o pagamento do atendimento."
         )
       }
 
       setPaymentInfo((current) => ({
         ...current,
         [request.id]: payment,
       }))
 
       // 2. Cria o Checkout Pro no Mercado Pago.
       const checkout = await callEdgeFunction(
         "criar-checkout-atendimento",
         {
           service_payment_id:
             payment.id,
         }
       )
 
       const checkoutUrl =
         checkout?.sandbox_checkout_url ||
         checkout?.checkout_url
 
       if (!checkoutUrl) {
         throw new Error(
           "O Mercado Pago não retornou a página de pagamento."
         )
       }
 
       window.location.href =
         checkoutUrl
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível abrir o pagamento do atendimento."
       )
     } finally {
       setPaymentBusyId(null)
     }
   }
 
 
   return (
     <section className="panel">
       <div className="eyebrow">ATENDIMENTOS</div>
       <h1>Meus Atendimentos</h1>
       <p className="muted">
         Acompanhe solicitações, respostas dos profissionais e seus atendimentos concluídos.
       </p>
 
       <div className="notice" style={{ marginTop: 16 }}>
         <strong>🚧 Novos atendimentos profissionais — Em breve.</strong>{" "}
         Durante o pré-lançamento, novas solicitações e pagamentos estão temporariamente indisponíveis.
         Esta página continuará exibindo eventuais registros já existentes.
       </div>
 
       <div style={{ marginTop: 18, marginBottom: 18 }}>
         <button className="primary small" onClick={carregar} disabled={loading}>
           {loading ? "Atualizando..." : "Atualizar"}
         </button>
       </div>
 
       {notice && <div className="notice">{notice}</div>}
       {loading && <div className="notice">Carregando seus atendimentos...</div>}
 
       {!loading && requests.length === 0 && !notice && (
         <div className="notice">Você ainda não possui solicitações de atendimento.</div>
       )}
 
       {!loading && requests.length > 0 && (
         <div className="grid">
           {requests.map((request) => {
             const [statusTitle, statusText] = statusInfo(request.status)
             const professional = professionals[request.profissional_id]
             const existingReview = reviews[request.id]
             const draft = getDraft(request.id)
 
             const professionalName =
               cleanDbText(professional?.nome_completo) ||
               cleanDbText(professional?.especialidade) ||
               cleanDbText(professional?.profissao) ||
               "Profissional"
 
             return (
               <article className="card" key={request.id}>
                 <div className="eyebrow">{statusTitle}</div>
                 <h3>{professionalName}</h3>
                 <p>{statusText}</p>
 
                 {cleanDbText(request.mensagem_usuario) && (
                   <p>
                     <strong>Sua mensagem:</strong>{" "}
                     {cleanDbText(request.mensagem_usuario)}
                   </p>
                 )}
 
                 <div className="chips">
                   {cleanDbText(request.modalidade) && (
                     <span>{cleanDbText(request.modalidade)}</span>
                   )}
                   {request.valor_combinado != null && (
                     <span>R$ {Number(request.valor_combinado).toFixed(2)}</span>
                   )}
                 </div>
 
                 {request.data_preferida && (
                   <p className="muted">
                     Data preferida: {formatDate(request.data_preferida)}
                   </p>
                 )}
 
                 {request.status === "pendente" && (
                   <div className="notice">Aguardando o profissional aceitar.</div>
                 )}
 
                 {["aceita", "confirmada", "em_atendimento"].includes(request.status) && (
                   <div className="notice">
                     <strong>Resposta do profissional:</strong>{" "}
                     {cleanDbText(request.resposta_profissional) ||
                       "Solicitação aceita pelo profissional."}
                     {request.aceito_em && (
                       <div style={{ marginTop: 8 }}>
                         Aceito em: {formatDate(request.aceito_em)}
                       </div>
                     )}
                   </div>
                 )}
 
                 {["aceita", "confirmada", "em_atendimento"].includes(request.status) &&
                   Number(request.valor_combinado || 0) > 0 && (
                     <div
                       className="card"
                       style={{ marginTop: 14 }}
                     >
                       <div className="eyebrow">
                         PAGAMENTO DO ATENDIMENTO
                       </div>
 
                       <h3>
                         R$ {Number(
                           request.valor_combinado
                         ).toFixed(2)}
                       </h3>
 
                       <p className="muted">
                         O pagamento é processado com segurança pelo Mercado Pago.
                       </p>
 
                       <button
                         className="primary small"
                         disabled={
                           paymentBusyId === request.id
                         }
                         onClick={() =>
                           pagarAtendimento(request)
                         }
                       >
                         {paymentBusyId === request.id
                           ? "Abrindo Mercado Pago..."
                           : "Pagar atendimento"}
                       </button>
                     </div>
                   )}
 
                 {["aceita", "confirmada", "em_atendimento", "concluida"].includes(request.status) && (
                   <div style={{ marginTop: 14 }}>
                     <button
                       className="primary small"
                       onClick={() =>
                         navigate(
                           `${routes.chat}?service_request_id=${encodeURIComponent(request.id)}`
                         )
                       }
                     >
                       Abrir chat seguro
                     </button>
                   </div>
                 )}
 
                 {request.status === "concluida" && (
                   <>
                     <div className="notice">
                       Atendimento concluído
                       {request.concluido_em
                         ? ` em ${formatDate(request.concluido_em)}.`
                         : "."}
                     </div>
 
                     {existingReview ? (
                       <div style={{ marginTop: 18 }}>
                         <div className="eyebrow">SUA AVALIAÇÃO</div>
                         <div style={{ fontSize: 24, marginTop: 6 }}>
                           {"★".repeat(Number(existingReview.nota || 0))}
                           {"☆".repeat(Math.max(0, 5 - Number(existingReview.nota || 0)))}
                         </div>
                         {cleanDbText(existingReview.comentario) && (
                           <p>{cleanDbText(existingReview.comentario)}</p>
                         )}
                         <p className="muted">
                           {existingReview.publicada
                             ? "Avaliação publicada."
                             : "Avaliação enviada e aguardando publicação."}
                         </p>
                       </div>
                     ) : (
                       <div style={{ marginTop: 18 }}>
                         <div className="eyebrow">AVALIAR PROFISSIONAL</div>
                         <h3>Como foi seu atendimento?</h3>
 
                         <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
                           {[1, 2, 3, 4, 5].map((value) => (
                             <button
                               type="button"
                               key={value}
                               className={Number(draft.nota) === value ? "primary small" : "ghost"}
                               onClick={() => updateDraft(request.id, { nota: value })}
                             >
                               {value} ★
                             </button>
                           ))}
                         </div>
 
                         <textarea
                           rows="4"
                           value={draft.comentario}
                           onChange={(event) =>
                             updateDraft(request.id, { comentario: event.target.value })
                           }
                           placeholder="Conte como foi sua experiência (opcional)..."
                           style={{
                             width: "100%",
                             border: "1px solid rgba(255,255,255,.12)",
                             background: "rgba(5,12,22,.72)",
                             color: "#fff",
                             borderRadius: 14,
                             padding: "13px 14px",
                             marginBottom: 12,
                           }}
                         />
 
                         <button
                           className="primary small"
                           disabled={reviewBusyId === request.id}
                           onClick={() => avaliar(request)}
                         >
                           {reviewBusyId === request.id
                             ? "Enviando avaliação..."
                             : "Enviar avaliação"}
                         </button>
                       </div>
                     )}
                   </>
                 )}
               </article>
             )
           })}
         </div>
       )}
     </section>
   )
 }
 
 
 function ChatSeguro({ session, search }) {
   const params = new URLSearchParams(search || "")
   const serviceRequestId =
     params.get("service_request_id") || ""
 
   const [thread, setThread] = useState(null)
   const [messages, setMessages] = useState([])
   const [currentUserId, setCurrentUserId] = useState(
     session?.user?.id || null
   )
   const [role, setRole] = useState("")
   const [input, setInput] = useState("")
   const [notice, setNotice] = useState("")
   const [loading, setLoading] = useState(true)
   const [sending, setSending] = useState(false)
 
   async function carregarMensagens(threadId, silent = false) {
     if (!threadId) return
 
     try {
       const data = await callEdgeFunction(
         "listar-mensagens-chat",
         {
           thread_id: threadId,
         }
       )
 
       setMessages(
         Array.isArray(data?.mensagens)
           ? data.mensagens
           : []
       )
 
       setCurrentUserId(
         data?.current_user_id ||
           session?.user?.id ||
           null
       )
 
       setRole(data?.papel || "")
     } catch (error) {
       if (!silent) {
         setNotice(
           error?.data?.error ||
             error?.message ||
             "Não foi possível carregar as mensagens."
         )
       }
     }
   }
 
   async function abrir() {
     if (!serviceRequestId) {
       setNotice(
         "Não foi possível identificar o atendimento."
       )
       setLoading(false)
       return
     }
 
     try {
       setLoading(true)
       setNotice("")
 
       const data = await callEdgeFunction(
         "abrir-chat-seguro",
         {
           service_request_id: serviceRequestId,
         }
       )
 
       if (!data?.thread?.id) {
         throw new Error(
           "O servidor não retornou um chat válido."
         )
       }
 
       setThread(data.thread)
 
       await carregarMensagens(
         data.thread.id
       )
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.data?.mensagem ||
           error?.message ||
           "Não foi possível abrir o chat."
       )
     } finally {
       setLoading(false)
     }
   }
 
   useEffect(() => {
     void abrir()
   }, [serviceRequestId])
 
   useEffect(() => {
     if (!thread?.id) return
 
     const timer = setInterval(() => {
       void carregarMensagens(
         thread.id,
         true
       )
     }, 5000)
 
     return () => {
       clearInterval(timer)
     }
   }, [thread?.id])
 
   async function enviar(event) {
     event.preventDefault()
 
     const mensagem = input.trim()
 
     if (
       !thread?.id ||
       !mensagem ||
       sending
     ) {
       return
     }
 
     try {
       setSending(true)
       setNotice("")
 
       const data = await callEdgeFunction(
         "enviar-mensagem-chat",
         {
           thread_id: thread.id,
           mensagem,
         }
       )
 
       if (data?.blocked) {
         setInput("")
         setNotice(
           data?.mensagem ||
             "Esta mensagem não é permitida. Não compartilhe contatos, links, redes sociais, pagamentos ou convites para continuar o atendimento fora do Real Me."
         )
         return
       }
 
       setInput("")
       await carregarMensagens(
         thread.id
       )
     } catch (error) {
       if (
         error?.data?.blocked === true
       ) {
         setInput("")
         setNotice(
           error?.data?.mensagem ||
             "Esta mensagem não é permitida. Para sua segurança, mantenha contatos, pagamentos e combinações de atendimento dentro do Real Me."
         )
       } else {
         setNotice(
           error?.data?.error ||
             error?.data?.mensagem ||
             error?.message ||
             "Não foi possível enviar a mensagem."
         )
       }
     } finally {
       setSending(false)
     }
   }
 
   function formatDate(value) {
     if (!value) return ""
 
     const date = new Date(value)
 
     if (
       Number.isNaN(
         date.getTime()
       )
     ) {
       return ""
     }
 
     return date.toLocaleString(
       "pt-BR",
       {
         dateStyle: "short",
         timeStyle: "short",
       }
     )
   }
 
   return (
     <section className="panel">
       <div className="eyebrow">
         CHAT SEGURO
       </div>
       <h1>
         Atendimento Real Me
       </h1>
 
       <p className="muted">
         {role === "profissional"
           ? "Converse com o usuário dentro da plataforma."
           : "Converse com o profissional dentro da plataforma."}
       </p>
 
       <div className="notice">
         Para sua segurança, não compartilhe telefone,
         e-mail, redes sociais, links externos ou pagamentos
         por fora da plataforma. Mensagens que tentem levar
         o atendimento para fora do Real Me podem ser bloqueadas.
       </div>
 
       {notice && (
         <div
           className="notice"
           style={{ marginTop: 12 }}
         >
           {notice}
         </div>
       )}
 
       {loading && (
         <div className="notice">
           Abrindo chat seguro...
         </div>
       )}
 
       {!loading && thread && (
         <>
           <div
             style={{
               marginTop: 18,
               border:
                 "1px solid rgba(255,255,255,.1)",
               borderRadius: 16,
               padding: 14,
               minHeight: 320,
               maxHeight: "56vh",
               overflowY: "auto",
               background:
                 "rgba(5,12,22,.38)",
             }}
           >
             {messages.length === 0 && (
               <p className="muted">
                 Nenhuma mensagem ainda.
               </p>
             )}
 
             {messages.map((message) => {
               const isSystem =
                 message.tipo === "sistema"
 
               const isMine =
                 message.remetente_id ===
                 currentUserId
 
               if (isSystem) {
                 return (
                   <div
                     key={message.id}
                     className="notice"
                     style={{
                       marginBottom: 12,
                       textAlign: "center",
                     }}
                   >
                     {message.conteudo}
                   </div>
                 )
               }
 
               return (
                 <div
                   key={message.id}
                   style={{
                     display: "flex",
                     justifyContent:
                       isMine
                         ? "flex-end"
                         : "flex-start",
                     marginBottom: 12,
                   }}
                 >
                   <div
                     style={{
                       width: "fit-content",
                       maxWidth: "78%",
                       padding:
                         "10px 12px",
                       borderRadius: 14,
                       background: isMine
                         ? "rgba(91,220,255,.14)"
                         : "rgba(255,255,255,.06)",
                       border:
                         "1px solid rgba(255,255,255,.1)",
                     }}
                   >
                     <div>
                       {message.conteudo}
                     </div>
 
                     <div
                       className="muted"
                       style={{
                         fontSize: 11,
                         marginTop: 6,
                       }}
                     >
                       {formatDate(
                         message.created_at
                       )}
                       {isMine &&
                       message.lida_em
                         ? " • Lida"
                         : ""}
                     </div>
                   </div>
                 </div>
               )
             })}
           </div>
 
           {thread.status === "ativa" ? (
             <form
               className="form"
               onSubmit={enviar}
               style={{ marginTop: 16 }}
             >
               <label>
                 Mensagem
                 <textarea
                   rows="4"
                   maxLength="4000"
                   value={input}
                   onChange={(event) =>
                     setInput(
                       event.target.value
                     )
                   }
                   placeholder="Digite sua mensagem..."
                 />
               </label>
 
               <button
                 className="primary"
                 disabled={
                   sending ||
                   !input.trim()
                 }
               >
                 {sending
                   ? "Enviando..."
                   : "Enviar mensagem"}
               </button>
             </form>
           ) : (
             <div
               className="notice"
               style={{ marginTop: 16 }}
             >
               Este chat está {thread.status}.
             </div>
           )}
 
           <div
             style={{
               display: "flex",
               gap: 10,
               flexWrap: "wrap",
               marginTop: 16,
             }}
           >
             <button
               className="ghost"
               onClick={() =>
                 navigate(
                   role === "profissional"
                     ? routes.painelProfissional
                     : routes.atendimentos
                 )
               }
             >
               Voltar
             </button>
 
             <button
               className="ghost"
               onClick={() =>
                 carregarMensagens(
                   thread.id
                 )
               }
             >
               Atualizar conversa
             </button>
           </div>
         </>
       )}
     </section>
   )
 }
 
 
 function FinanceiroUsuario() {
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
   const [data, setData] = useState(null)

   const money = (v) => (Number(v || 0) / 100).toLocaleString("pt-BR", {
     style: "currency", currency: "BRL"
   })
   const dateTime = (v) => {
     if (!v) return ""
     const d = new Date(v)
     return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("pt-BR", {
       dateStyle: "short", timeStyle: "short"
     })
   }
   const paymentLabel = (s) => ({
     pendente:"Pendente", aguardando_pagamento:"Aguardando pagamento",
     pago:"Pago", falhou:"Falhou", cancelado:"Cancelado",
     reembolsado:"Reembolsado", disponivel_repasse:"Pago", repassado:"Pago"
   }[s] || s || "Registrado")
   const subscriptionLabel = (s) => ({
     ativa:"Ativa", trial:"Período de teste", pendente:"Pendente",
     cancelada:"Cancelada", expirada:"Expirada",
     inadimplente:"Pagamento pendente"
   }[s] || s || "Registrada")

   useEffect(() => {
     let active = true
     ;(async () => {
       try {
         setLoading(true)
         const result = await callEdgeFunction("obter-financeiro-usuario", {})
         if (active) setData(result)
       } catch (error) {
         if (active) setNotice(
           error?.data?.error || error?.message ||
           "Não foi possível carregar seu histórico financeiro."
         )
       } finally {
         if (active) setLoading(false)
       }
     })()
     return () => { active = false }
   }, [])

   if (loading) return <div className="card">Carregando seu histórico financeiro...</div>

   const plano = data?.plano_atual || { nome:"Free", premium:false, status:"ativa" }
   const pagamentos = Array.isArray(data?.pagamentos) ? data.pagamentos : []
   const assinaturas = Array.isArray(data?.assinaturas) ? data.assinaturas : []

   return (
     <section className="panel">
       <div className="eyebrow">MINHA CONTA</div>
       <h1>Meu Financeiro</h1>
       <p className="muted">Acompanhe seu plano, assinaturas e pagamentos de atendimentos.</p>
       {notice && <div className="notice">{notice}</div>}

       <div className="grid" style={{ marginTop:20 }}>
         <article className="card">
           <div className="eyebrow">PLANO ATUAL</div>
           <h2>{plano.nome || "Free"}</h2>
           <p><strong>Status:</strong> {subscriptionLabel(plano.status)}</p>
           {plano.premium ? (
             <>
               <p className="muted">Atendimentos profissionais sem limite mensal.</p>
               {plano.ciclo && <p className="muted">Ciclo: {plano.ciclo}</p>}
               {plano.fim_periodo_em && <p className="muted">Período atual até {dateTime(plano.fim_periodo_em)}</p>}
             </>
           ) : (
             <>
               <p className="muted">1 atendimento profissional por mês.</p>
               <button className="primary small" onClick={() => navigate(routes.planos)}>
                 Conhecer Premium
               </button>
             </>
           )}
         </article>
         <article className="card">
           <div className="eyebrow">PAGAMENTOS</div>
           <div className="price">{pagamentos.length}</div>
           <p className="muted">Pagamentos de atendimento registrados.</p>
         </article>
         <article className="card">
           <div className="eyebrow">ASSINATURAS</div>
           <div className="price">{assinaturas.length}</div>
           <p className="muted">Registros de assinatura da sua conta.</p>
         </article>
       </div>

       <div style={{ marginTop:30 }}>
         <h2>Pagamentos de atendimentos</h2>
         {pagamentos.length === 0 ? <p className="muted">Você ainda não possui pagamentos de atendimentos registrados.</p> : (
           <div className="grid">
             {pagamentos.map((p) => (
               <article className="card" key={p.id}>
                 <div className="eyebrow">{paymentLabel(p.status)}</div>
                 <h3>{money(p.valor_centavos)}</h3>
                 <p><strong>Profissional:</strong> {p.profissional_nome || "Profissional"}</p>
                 <p className="muted">{dateTime(p.pago_em || p.updated_at || p.created_at)}</p>
               </article>
             ))}
           </div>
         )}
       </div>

       <div style={{ marginTop:30 }}>
         <h2>Histórico de assinaturas</h2>
         {assinaturas.length === 0 ? <p className="muted">Nenhuma assinatura Premium registrada.</p> : (
           <div className="grid">
             {assinaturas.map((s) => (
               <article className="card" key={s.id}>
                 <div className="eyebrow">{subscriptionLabel(s.status)}</div>
                 <h3>{s.plano_nome || "Plano"}</h3>
                 {s.ciclo && <p><strong>Ciclo:</strong> {s.ciclo}</p>}
                 <p className="muted">Criada em {dateTime(s.inicio_em || s.created_at)}</p>
                 {s.fim_periodo_em && <p className="muted">Período até {dateTime(s.fim_periodo_em)}</p>}
               </article>
             ))}
           </div>
         )}
       </div>
     </section>
   )
 }

 function PainelProfissional({ session }) {
  const [profile, setProfile] = useState(null)
  const [requests, setRequests] = useState([])
  const [finance, setFinance] = useState({
    payments: [],
    wallet: null,
    events: [],
    payoutAccount: null,
    payouts: [],
    unavailable: false,
  })
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState("")
  const [busyId, setBusyId] = useState(null)
  const [payoutBusy, setPayoutBusy] = useState(false)
  const [payoutValue, setPayoutValue] = useState("")
  const [payoutForm, setPayoutForm] = useState({
    tipo_chave_pix: "cpf",
    chave_pix: "",
    titular_nome: "",
    titular_documento: "",
  })

  function money(value) {
    return Number(value || 0).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    })
  }

  function dateTime(value) {
    if (!value) return ""
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return ""
    return date.toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    })
  }

  function firstNumber(object, keys, fallback = 0) {
    for (const key of keys) {
      const value = object?.[key]
      if (value !== null && value !== undefined && value !== "") {
        const number = Number(value)
        if (Number.isFinite(number)) return number
      }
    }
    return fallback
  }

  function paymentStatusLabel(status) {
    const value = cleanDbText(status).toLowerCase()
    const labels = {
      pending: "Aguardando pagamento",
      pendente: "Aguardando pagamento",
      approved: "Pago",
      aprovado: "Pago",
      paid: "Pago",
      pago: "Pago",
      available: "Disponível para repasse",
      disponivel: "Disponível para repasse",
      transferred: "Repassado",
      repassado: "Repassado",
      refunded: "Reembolsado",
      reembolsado: "Reembolsado",
      cancelled: "Cancelado",
      cancelado: "Cancelado",
      rejected: "Pagamento recusado",
      recusado: "Pagamento recusado",
    }
    return labels[value] || status || "Registrado"
  }

  async function carregarFinanceiro() {
    try {
      const data = await callEdgeFunction(
        "obter-financeiro-profissional",
        {}
      )

      const payoutAccount =
        data?.conta_repasse || null

      setFinance({
        payments:
          Array.isArray(data?.pagamentos)
            ? data.pagamentos
            : [],
        wallet:
          data?.carteira || null,
        events:
          Array.isArray(data?.eventos)
            ? data.eventos
            : [],
        payoutAccount,
        payouts:
          Array.isArray(data?.repasses)
            ? data.repasses
            : [],
        unavailable: false,
      })

      if (payoutAccount) {
        setPayoutForm({
          tipo_chave_pix:
            payoutAccount.tipo_chave_pix || "cpf",
          chave_pix:
            payoutAccount.chave_pix || "",
          titular_nome:
            payoutAccount.titular_nome || "",
          titular_documento:
            payoutAccount.titular_documento || "",
        })
      }
    } catch (error) {
      console.error(
        "Erro ao carregar financeiro profissional:",
        error
      )

      setFinance({
        payments: [],
        wallet: null,
        events: [],
        payoutAccount: null,
        payouts: [],
        unavailable: true,
      })
    }
  }

  async function carregar() {
    const userId = session?.user?.id
    if (!userId) return

    try {
      setLoading(true)
      setNotice("")

      const { data: professional, error: profileError } = await supabase
        .from("professional_profiles")
        .select("id, profissao, especialidade, aprovado, status_verificacao, valor_consulta")
        .eq("id", userId)
        .maybeSingle()

      if (profileError) throw profileError
      setProfile(professional || null)

      if (!professional) {
        setRequests([])
        setFinance({
          payments: [],
          wallet: null,
          events: [],
          payoutAccount: null,
          payouts: [],
          unavailable: false,
        })
        return
      }

      const [{ data: serviceRequests, error: requestsError }] =
        await Promise.all([
          supabase
            .from("service_requests")
            .select(`
              id,
              created_at,
              usuario_id,
              profissional_id,
              status,
              mensagem_usuario,
              modalidade,
              data_preferida,
              valor_combinado,
              resposta_profissional,
              aceito_em,
              concluido_em
            `)
            .eq("profissional_id", professional.id)
            .order("created_at", { ascending: false }),

          carregarFinanceiro(),
        ])

      if (requestsError) throw requestsError
      setRequests(Array.isArray(serviceRequests) ? serviceRequests : [])
    } catch (error) {
      console.error(error)
      setNotice(
        error?.message ||
          "Não foi possível carregar todos os dados do painel profissional."
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void carregar()
  }, [session?.user?.id])

  async function salvarDadosRepasse() {
    try {
      setPayoutBusy(true)
      setNotice("")

      const data = await callEdgeFunction(
        "salvar-dados-repasse-profissional",
        payoutForm
      )

      setNotice(
        data?.mensagem ||
          "Dados de repasse salvos."
      )

      await carregarFinanceiro()
    } catch (error) {
      setNotice(
        error?.data?.error ||
          error?.message ||
          "Não foi possível salvar os dados de repasse."
      )
    } finally {
      setPayoutBusy(false)
    }
  }

  async function solicitarRepasse() {
    const valor =
      Number(
        String(payoutValue)
          .replace(/\./g, "")
          .replace(",", ".")
      )

    if (
      !Number.isFinite(valor) ||
      valor <= 0
    ) {
      setNotice(
        "Informe um valor válido para o repasse."
      )
      return
    }

    const valorCentavos =
      Math.round(valor * 100)

    const saldoDisponivelCentavos =
      Number(
        finance.wallet
          ?.saldo_disponivel_centavos ||
        0
      )

    if (
      valorCentavos >
      saldoDisponivelCentavos
    ) {
      setNotice(
        "O valor solicitado é maior que o saldo disponível."
      )
      return
    }

    try {
      setPayoutBusy(true)
      setNotice("")

      const data = await callEdgeFunction(
        "solicitar-repasse-profissional",
        {
          valor_centavos:
            valorCentavos,
        }
      )

      setPayoutValue("")
      setNotice(
        data?.mensagem ||
          "Solicitação de repasse enviada."
      )

      await carregarFinanceiro()
    } catch (error) {
      setNotice(
        error?.data?.error ||
          error?.message ||
          "Não foi possível solicitar o repasse."
      )
    } finally {
      setPayoutBusy(false)
    }
  }

  async function aceitar(requestId) {
    try {
      setBusyId(requestId)
      const data = await callEdgeFunction("aceitar-solicitacao-servico", {
        service_request_id: requestId,
        resposta_profissional: "Solicitação aceita pelo profissional.",
      })
      setNotice(data?.mensagem || "Solicitação aceita.")
      await carregar()
    } catch (error) {
      setNotice(error?.data?.error || error?.message || "Não foi possível aceitar.")
    } finally {
      setBusyId(null)
    }
  }

  async function concluir(requestId) {
    try {
      setBusyId(requestId)
      const data = await callEdgeFunction("concluir-solicitacao-servico", {
        service_request_id: requestId,
      })
      setNotice(data?.mensagem || "Atendimento concluído.")
      await carregar()
    } catch (error) {
      setNotice(error?.data?.error || error?.message || "Não foi possível concluir.")
    } finally {
      setBusyId(null)
    }
  }

  const paidStatuses = new Set([
    "approved", "aprovado", "paid", "pago",
    "available", "disponivel", "transferred", "repassado",
  ])

  const pendingStatuses = new Set([
    "pending", "pendente", "in_process", "processing",
  ])

  const paidPayments = finance.payments.filter((payment) =>
    paidStatuses.has(cleanDbText(payment.status).toLowerCase())
  )

  const pendingPayments = finance.payments.filter((payment) =>
    pendingStatuses.has(cleanDbText(payment.status).toLowerCase())
  )

  const professionalValue = (payment) =>
    Number(payment?.valor_profissional_centavos || 0) / 100

  const totalPaid = paidPayments.reduce(
    (sum, payment) => sum + professionalValue(payment),
    0
  )

  const totalPending = pendingPayments.reduce(
    (sum, payment) => sum + professionalValue(payment),
    0
  )

  const walletAvailable =
    Number(finance.wallet?.saldo_disponivel_centavos || 0) / 100

  const walletPending =
    Number(finance.wallet?.saldo_pendente_centavos || 0) / 100

  const walletTransferred =
    Number(finance.wallet?.total_repassado_centavos || 0) / 100

  const completedCount = requests.filter(
    (request) => request.status === "concluida"
  ).length

  return (
    <section className="panel">
      <div className="eyebrow">PAINEL PROFISSIONAL</div>
      <h1>Atendimentos e financeiro</h1>

      {notice && <div className="notice">{notice}</div>}
      {loading && <div className="notice">Carregando painel...</div>}

      {!loading && !profile && (
        <div className="notice">
          Você ainda não possui perfil profissional.
          <div style={{ marginTop: 12 }}>
            <button className="primary small" onClick={() => navigate(routes.cadastroProfissional)}>
              Criar perfil profissional
            </button>
          </div>
        </div>
      )}

      {!loading && profile && (
        <>
          <article className="card">
            <h3>{profile.profissao || "Profissional"}</h3>
            <p>{profile.especialidade || ""}</p>
            <div className="chips">
              <span>{profile.aprovado ? "Aprovado" : "Aguardando aprovação"}</span>
              {profile.status_verificacao && <span>{profile.status_verificacao}</span>}
            </div>
          </article>

          <section style={{ marginTop: 28 }}>
            <div className="eyebrow">FINANCEIRO</div>
            <h2>Meus ganhos</h2>
            <p className="muted">
              Acompanhe valores dos atendimentos processados dentro do Real Me.
            </p>

            {finance.unavailable && (
              <div className="notice">
                O financeiro ainda não pôde ser lido por esta conta. Os atendimentos
                continuam funcionando normalmente; pode ser necessário liberar a
                leitura financeira do próprio profissional no Supabase.
              </div>
            )}

            <div className="grid" style={{ marginTop: 18 }}>
              <article className="card">
                <div className="eyebrow">DISPONÍVEL</div>
                <div className="price">{money(walletAvailable)}</div>
                <p className="muted">Valor disponível para repasse.</p>
              </article>

              <article className="card">
                <div className="eyebrow">PENDENTE</div>
                <div className="price">{money(walletPending)}</div>
                <p className="muted">Pagamentos ainda em processamento ou liberação.</p>
              </article>

              <article className="card">
                <div className="eyebrow">JÁ REPASSADO</div>
                <div className="price">{money(walletTransferred)}</div>
                <p className="muted">Total registrado como repassado.</p>
              </article>

              <article className="card">
                <div className="eyebrow">ATENDIMENTOS</div>
                <div className="price">{completedCount}</div>
                <p className="muted">
                  {paidPayments.length} pagamento(s) identificado(s) como pago(s).
                </p>
              </article>
            </div>

            <div style={{ marginTop: 28 }}>
              <div className="eyebrow">
                REPASSES
              </div>
              <h2>Receber meus ganhos</h2>

              <div className="grid">
                <article className="card">
                  <h3>Dados para receber via PIX</h3>

                  <div className="form">
                    <label>
                      Tipo de chave PIX
                      <select
                        value={
                          payoutForm.tipo_chave_pix
                        }
                        onChange={(event) =>
                          setPayoutForm((current) => ({
                            ...current,
                            tipo_chave_pix:
                              event.target.value,
                          }))
                        }
                      >
                        <option value="cpf">
                          CPF
                        </option>
                        <option value="cnpj">
                          CNPJ
                        </option>
                        <option value="email">
                          E-mail
                        </option>
                        <option value="telefone">
                          Telefone
                        </option>
                        <option value="aleatoria">
                          Chave aleatória
                        </option>
                      </select>
                    </label>

                    <label>
                      Chave PIX
                      <input
                        value={payoutForm.chave_pix}
                        onChange={(event) =>
                          setPayoutForm((current) => ({
                            ...current,
                            chave_pix:
                              event.target.value,
                          }))
                        }
                        placeholder="Informe sua chave PIX"
                      />
                    </label>

                    <label>
                      Nome do titular
                      <input
                        value={payoutForm.titular_nome}
                        onChange={(event) =>
                          setPayoutForm((current) => ({
                            ...current,
                            titular_nome:
                              event.target.value,
                          }))
                        }
                        placeholder="Nome completo do titular"
                      />
                    </label>

                    <label>
                      CPF/CNPJ do titular
                      <input
                        value={
                          payoutForm.titular_documento
                        }
                        onChange={(event) =>
                          setPayoutForm((current) => ({
                            ...current,
                            titular_documento:
                              event.target.value,
                          }))
                        }
                        placeholder="Opcional"
                      />
                    </label>

                    <button
                      type="button"
                      className="primary small"
                      disabled={payoutBusy}
                      onClick={salvarDadosRepasse}
                    >
                      {payoutBusy
                        ? "Salvando..."
                        : finance.payoutAccount
                        ? "Atualizar dados PIX"
                        : "Salvar dados PIX"}
                    </button>
                  </div>
                </article>

                <article className="card">
                  <h3>Solicitar repasse</h3>

                  <p className="muted">
                    Saldo disponível:{" "}
                    <strong>
                      {money(walletAvailable)}
                    </strong>
                  </p>

                  {!finance.payoutAccount ? (
                    <div className="notice">
                      Salve seus dados PIX antes de
                      solicitar um repasse.
                    </div>
                  ) : (
                    <>
                      <label
                        style={{
                          display: "grid",
                          gap: 7,
                          marginTop: 14,
                        }}
                      >
                        Valor do repasse
                        <input
                          value={payoutValue}
                          onChange={(event) =>
                            setPayoutValue(
                              event.target.value
                            )
                          }
                          placeholder="Ex.: 150,00"
                        />
                      </label>

                      <button
                        type="button"
                        className="primary small"
                        style={{ marginTop: 14 }}
                        disabled={
                          payoutBusy ||
                          walletAvailable <= 0
                        }
                        onClick={solicitarRepasse}
                      >
                        {payoutBusy
                          ? "Enviando..."
                          : "Solicitar repasse"}
                      </button>
                    </>
                  )}
                </article>
              </div>

              <div style={{ marginTop: 22 }}>
                <h3>Histórico de repasses</h3>

                {finance.payouts.length === 0 ? (
                  <p className="muted">
                    Nenhuma solicitação de repasse
                    registrada.
                  </p>
                ) : (
                  <div className="grid">
                    {finance.payouts.map((payout) => (
                      <article
                        className="card"
                        key={payout.id}
                      >
                        <div className="eyebrow">
                          {paymentStatusLabel(
                            payout.status
                          )}
                        </div>

                        <h3>
                          {money(
                            Number(
                              payout.valor_centavos ||
                              0
                            ) / 100
                          )}
                        </h3>

                        <p className="muted">
                          Solicitado:{" "}
                          {dateTime(
                            payout.solicitado_em ||
                              payout.created_at
                          )}
                        </p>

                        {payout.processado_em && (
                          <p className="muted">
                            Processado:{" "}
                            {dateTime(
                              payout.processado_em
                            )}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div style={{ marginTop: 28 }}>
              <h2>Histórico financeiro</h2>

              {finance.payments.length === 0 ? (
                <p className="muted">
                  Nenhum pagamento de atendimento registrado até o momento.
                </p>
              ) : (
                <div className="grid">
                  {finance.payments.map((payment) => (
                    <article className="card" key={payment.id}>
                      <div className="eyebrow">
                        {paymentStatusLabel(payment.status)}
                      </div>
                      <h3>{money(professionalValue(payment))}</h3>
                      <p className="muted">
                        {dateTime(
                          payment.paid_at ||
                          payment.aprovado_em ||
                          payment.updated_at ||
                          payment.created_at
                        )}
                      </p>
                      {payment.service_request_id && (
                        <p className="muted">
                          Atendimento: {String(payment.service_request_id).slice(0, 8)}…
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>

            {finance.events.length > 0 && (
              <div style={{ marginTop: 28 }}>
                <h2>Movimentações</h2>
                <div className="grid">
                  {finance.events.slice(0, 20).map((event) => (
                    <article className="card" key={event.id}>
                      <div className="eyebrow">
                        {cleanDbText(event.tipo || event.type || event.status) || "MOVIMENTAÇÃO"}
                      </div>
                      <h3>
                        {money(
                          Number(event.valor_centavos || 0) / 100
                        )}
                      </h3>
                      <p className="muted">{dateTime(event.created_at)}</p>
                      {cleanDbText(event.descricao || event.description) && (
                        <p>{cleanDbText(event.descricao || event.description)}</p>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section style={{ marginTop: 28 }}>
            <h2>Solicitações</h2>

            {requests.length === 0 ? (
              <p className="muted">Nenhuma solicitação encontrada.</p>
            ) : (
              <div className="grid">
                {requests.map((request) => (
                  <article className="card" key={request.id}>
                    <div className="eyebrow">{request.status || "pendente"}</div>
                    <h3>{request.modalidade || "Atendimento"}</h3>
                    <p>{request.mensagem_usuario || ""}</p>
                    {request.valor_combinado != null && (
                      <div className="price">
                        {money(request.valor_combinado)}
                      </div>
                    )}

                    {request.status === "pendente" && (
                      <button
                        className="primary small"
                        disabled={busyId === request.id}
                        onClick={() => aceitar(request.id)}
                      >
                        Aceitar
                      </button>
                    )}

                    {request.status === "aceita" && (
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <button
                          className="primary small"
                          onClick={() =>
                            navigate(
                              `${routes.chat}?service_request_id=${encodeURIComponent(request.id)}`
                            )
                          }
                        >
                          Abrir chat seguro
                        </button>

                        <button
                          className="ghost"
                          disabled={busyId === request.id}
                          onClick={() => concluir(request.id)}
                        >
                          Concluir atendimento
                        </button>
                      </div>
                    )}

                    {["confirmada", "em_atendimento"].includes(request.status) && (
                      <button
                        className="primary small"
                        onClick={() =>
                          navigate(
                            `${routes.chat}?service_request_id=${encodeURIComponent(request.id)}`
                          )
                        }
                      >
                        Abrir chat seguro
                      </button>
                    )}

                    {request.status === "concluida" && (
                      <>
                        <div className="notice">Atendimento concluído.</div>
                        <div style={{ marginTop: 12 }}>
                          <button
                            className="ghost"
                            onClick={() =>
                              navigate(
                                `${routes.chat}?service_request_id=${encodeURIComponent(request.id)}`
                              )
                            }
                          >
                            Ver histórico do chat
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </section>
  )
}


function Admin({ session }) {
   const [tab, setTab] = useState("contas")
   const [accounts, setAccounts] = useState([])
   const [pendingProfessionals, setPendingProfessionals] = useState([])
   const [reviewsData, setReviewsData] = useState(null)
   const [securityData, setSecurityData] = useState(null)
   const [riskData, setRiskData] = useState(null)
   const [financeData, setFinanceData] = useState(null)
   const [loading, setLoading] = useState(true)
   const [notice, setNotice] = useState("")
   const [busyId, setBusyId] = useState(null)
   const [adminActionTarget, setAdminActionTarget] = useState(null)
   const [adminAction, setAdminAction] = useState("advertencia")
   const [adminReason, setAdminReason] = useState("")
   const [adminUntil, setAdminUntil] = useState("")
   const [adminHistory, setAdminHistory] = useState(null)
   const [editingId, setEditingId] = useState(null)
   const [draft, setDraft] = useState(null)
   const [search, setSearch] = useState("")
 
   async function carregarTudo() {
     try {
       setLoading(true)
       setNotice("")
 
       const [
         accountsResult,
         professionalsResult,
         reviewsResult,
         securityResult,
         riskResult,
         financeResult,
       ] = await Promise.allSettled([
         callEdgeFunction("admin-listar-contas", {}),
         callEdgeFunction("listar-profissionais-pendentes", {}),
         callEdgeFunction("listar-avaliacoes-pendentes", {}),
         callEdgeFunction("admin-listar-ocorrencias-chat", {}),
         callEdgeFunction("admin-listar-risco-contas", {}),
         callEdgeFunction("admin-obter-financeiro", {}),
       ])
 
       if (accountsResult.status === "fulfilled") {
         setAccounts(
           Array.isArray(accountsResult.value?.contas)
             ? accountsResult.value.contas
             : []
         )
       } else {
         const error = accountsResult.reason
         setNotice(
           error?.data?.error ||
             error?.message ||
             "Não foi possível carregar as contas."
         )
       }
 
       if (professionalsResult.status === "fulfilled") {
         setPendingProfessionals(
           Array.isArray(professionalsResult.value?.profissionais)
             ? professionalsResult.value.profissionais
             : []
         )
       }
 
       if (reviewsResult.status === "fulfilled") {
         setReviewsData(reviewsResult.value)
       }
 
       if (securityResult.status === "fulfilled") {
         setSecurityData(securityResult.value)
       }
 
       if (riskResult.status === "fulfilled") {
         setRiskData(riskResult.value)
       }

       if (financeResult.status === "fulfilled") {
         setFinanceData(financeResult.value)
       } else {
         console.error(
           "Erro ao carregar financeiro administrativo:",
           financeResult.reason
         )
         setFinanceData(null)
       }
     } finally {
       setLoading(false)
     }
   }
 
   useEffect(() => {
     void carregarTudo()
   }, [session?.user?.id])
 
   function abrirEdicao(account) {
     const profile = account.profile || {}
     const professional = account.professional || {}
     const privateContact = account.private_contact || {}
 
     setEditingId(account.id)
     setDraft({
       user_id: account.id,
       email: account.email || "",
       apelido: profile.apelido || "",
       cidade: profile.cidade || "",
       estado: profile.estado || "",
       ativo: profile.ativo !== false,
       tipo_conta: profile.tipo_conta || "usuario",
       profissional: Boolean(account.professional),
       nome_completo: professional.nome_completo || "",
       profissao: professional.profissao || "",
       especialidade: professional.especialidade || "",
       registro_profissional:
         professional.registro_profissional || "",
       bio: professional.bio || "",
       cidade_atendimento:
         professional.cidade_atendimento || "",
       estado_atendimento:
         professional.estado_atendimento || "",
       atende_online:
         professional.atende_online === true,
       atende_presencial:
         professional.atende_presencial === true,
       valor_consulta:
         professional.valor_consulta ?? "",
       anos_experiencia:
         professional.anos_experiencia ?? "",
       aprovado:
         professional.aprovado === true,
       status_verificacao:
         professional.status_verificacao || "",
       telefone_whatsapp:
         privateContact.telefone_whatsapp || "",
     })
   }
 
   function setDraftField(name, value) {
     setDraft((current) => ({
       ...current,
       [name]: value,
     }))
   }
 
   async function salvarEdicao() {
     if (!draft?.user_id) return
 
     try {
       setBusyId(draft.user_id)
       setNotice("")
 
       const data = await callEdgeFunction(
         "admin-atualizar-conta",
         draft
       )
 
       setNotice(
         data?.mensagem ||
           "Dados atualizados com sucesso."
       )
 
       setEditingId(null)
       setDraft(null)
 
       await carregarTudo()
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível salvar as alterações."
       )
     } finally {
       setBusyId(null)
     }
   }
 
   async function revisarProfissional(
     profissionalId,
     acao
   ) {
     try {
       setBusyId(profissionalId)
       setNotice("")
 
       const data = await callEdgeFunction(
         "revisar-profissional",
         {
           profissional_id: profissionalId,
           acao,
         }
       )
 
       setNotice(
         data?.mensagem ||
           (acao === "aprovar"
             ? "Profissional aprovado."
             : "Profissional reprovado.")
       )
 
       await carregarTudo()
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível revisar o profissional."
       )
     } finally {
       setBusyId(null)
     }
   }
 
   async function revisarOcorrencia(flagId) {
     try {
       setBusyId(flagId)
       setNotice("")
 
       const data = await callEdgeFunction(
         "admin-revisar-ocorrencia-chat",
         {
           flag_id: flagId,
         }
       )
 
       setNotice(
         data?.mensagem ||
           "Ocorrência marcada como revisada."
       )
 
       const refreshed = await callEdgeFunction(
         "admin-listar-ocorrencias-chat",
         {}
       )
 
       setSecurityData(refreshed)
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível revisar a ocorrência."
       )
     } finally {
       setBusyId(null)
     }
   }
 
   async function abrirAcoesConta(account) {
     try {
       setAdminActionTarget(account)
       setAdminAction("advertencia")
       setAdminReason("")
       setAdminUntil("")
       setAdminHistory(null)
 
       const data = await callEdgeFunction(
         "admin-listar-acoes-conta",
         {
           user_id: account.user_id,
         }
       )
 
       setAdminHistory(data)
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível carregar o histórico administrativo."
       )
     }
   }
 
   async function aplicarAcaoAdministrativa() {
     if (!adminActionTarget?.user_id) return
 
     if (!adminReason.trim()) {
       setNotice("Informe o motivo da ação administrativa.")
       return
     }
 
     try {
       setBusyId(adminActionTarget.user_id)
       setNotice("")
 
       const payload = {
         user_id: adminActionTarget.user_id,
         acao: adminAction,
         motivo: adminReason.trim(),
       }
 
       if (
         ["restringir_chat", "suspender_conta"].includes(adminAction) &&
         adminUntil
       ) {
         payload.fim_previsto_em = new Date(adminUntil).toISOString()
       }
 
       const data = await callEdgeFunction(
         "admin-aplicar-acao-conta",
         payload
       )
 
       setNotice(
         data?.mensagem ||
           "Ação administrativa aplicada com sucesso."
       )
 
       const history = await callEdgeFunction(
         "admin-listar-acoes-conta",
         {
           user_id: adminActionTarget.user_id,
         }
       )
 
       setAdminHistory(history)
 
       const riskRefresh = await callEdgeFunction(
         "admin-listar-risco-contas",
         {}
       )
 
       setRiskData(riskRefresh)
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível aplicar a ação administrativa."
       )
     } finally {
       setBusyId(null)
     }
   }
 
   async function processarRepasseAdmin(
     payout,
     status
   ) {
     try {
       setBusyId(
         `payout-${payout.id}`
       )
       setNotice("")

       const data =
         await callEdgeFunction(
           "admin-processar-repasse",
           {
             payout_id:
               payout.id,
             status,
           }
         )

       setNotice(
         data?.mensagem ||
           "Repasse atualizado."
       )

       const refreshed =
         await callEdgeFunction(
           "admin-obter-financeiro",
           {}
         )

       setFinanceData(refreshed)
     } catch (error) {
       setNotice(
         error?.data?.error ||
           error?.message ||
           "Não foi possível processar o repasse."
       )
     } finally {
       setBusyId(null)
     }
   }

   function adminMoneyFromCents(value) {
     return (Number(value || 0) / 100).toLocaleString(
       "pt-BR",
       {
         style: "currency",
         currency: "BRL",
       }
     )
   }

   function adminDate(value) {
     if (!value) return ""
     const date = new Date(value)
     if (Number.isNaN(date.getTime())) return ""

     return date.toLocaleString("pt-BR", {
       dateStyle: "short",
       timeStyle: "short",
     })
   }

   function paymentAdminLabel(status) {
     const labels = {
       pendente: "Pendente",
       aguardando_pagamento: "Aguardando pagamento",
       pago: "Pago",
       falhou: "Falhou",
       cancelado: "Cancelado",
       reembolsado: "Reembolsado",
       disponivel_repasse: "Disponível para repasse",
       repassado: "Repassado",
     }

     return labels[status] || status || "Registrado"
   }

   function subscriptionAdminLabel(status) {
     const labels = {
       ativa: "Ativa",
       trial: "Trial",
       pendente: "Pendente",
       cancelada: "Cancelada",
       expirada: "Expirada",
       inadimplente: "Inadimplente",
     }

     return labels[status] || status || "Registrada"
   }

   const filteredAccounts = useMemo(() => {
     const term = search.trim().toLowerCase()
 
     if (!term) return accounts
 
     return accounts.filter((account) => {
       const profile = account.profile || {}
       const professional = account.professional || {}
 
       return [
         account.email,
         profile.apelido,
         profile.tipo_conta,
         profile.cidade,
         profile.estado,
         professional.nome_completo,
         professional.profissao,
         professional.especialidade,
         professional.registro_profissional,
       ]
         .filter(Boolean)
         .some((value) =>
           String(value).toLowerCase().includes(term)
         )
     })
   }, [accounts, search])
 
   function ContaCard({ account }) {
     const profile = account.profile || {}
     const professional = account.professional || {}
     const privateContact = account.private_contact || {}
 
     return (
       <article className="card">
         <div className="eyebrow">
           {profile.tipo_conta || "usuario"}
         </div>
 
         <h3>
           {cleanDbText(professional.nome_completo) ||
             cleanDbText(profile.apelido) ||
             account.email ||
             "Conta"}
         </h3>
 
         <p>
           <strong>E-mail:</strong>{" "}
           {account.email || "Não informado"}
         </p>
 
         <p>
           <strong>Status:</strong>{" "}
           {profile.ativo === false ? "Inativo" : "Ativo"}
         </p>
 
         {joinClean([
           profile.cidade,
           profile.estado,
         ]) && (
           <p>
             <strong>Localização:</strong>{" "}
             {joinClean([
               profile.cidade,
               profile.estado,
             ])}
           </p>
         )}
 
         {account.professional && (
           <>
             <hr
               style={{
                 border: 0,
                 borderTop:
                   "1px solid rgba(255,255,255,.1)",
                 margin: "16px 0",
               }}
             />
 
             <p>
               <strong>Profissão:</strong>{" "}
               {cleanDbText(professional.profissao) ||
                 "Não informada"}
             </p>
 
             <p>
               <strong>Especialidade:</strong>{" "}
               {cleanDbText(
                 professional.especialidade
               ) || "Não informada"}
             </p>
 
             <p>
               <strong>Registro:</strong>{" "}
               {cleanDbText(
                 professional.registro_profissional
               ) || "Não informado"}
             </p>
 
             <p>
               <strong>Telefone/WhatsApp privado:</strong>{" "}
               {cleanDbText(
                 privateContact.telefone_whatsapp
               ) || "Não informado"}
             </p>
 
             <p>
               <strong>Verificação:</strong>{" "}
               {professional.status_verificacao ||
                 "pendente"}
             </p>
           </>
         )}
 
         <button
           className="primary small"
           onClick={() => abrirEdicao(account)}
         >
           Editar dados
         </button>
       </article>
     )
   }
 
   return (
     <section className="panel">
       <div className="eyebrow">ADMIN</div>
       <h1>Painel administrativo</h1>
 
       <p className="muted">
         Gerencie usuários, profissionais e pendências
         da plataforma.
       </p>
 
       {notice && (
         <div className="notice">{notice}</div>
       )}
 
       <div
         style={{
           display: "flex",
           gap: 10,
           flexWrap: "wrap",
           marginTop: 18,
           marginBottom: 22,
         }}
       >
         <button
           className={
             tab === "contas"
               ? "primary small"
               : "ghost"
           }
           onClick={() => setTab("contas")}
         >
           Usuários e profissionais
         </button>
 
         <button
           className={
             tab === "pendentes"
               ? "primary small"
               : "ghost"
           }
           onClick={() => setTab("pendentes")}
         >
           Aprovações profissionais
         </button>
 
         <button
           className={
             tab === "avaliacoes"
               ? "primary small"
               : "ghost"
           }
           onClick={() => setTab("avaliacoes")}
         >
           Avaliações
         </button>
 
         <button
           className={
             tab === "seguranca"
               ? "primary small"
               : "ghost"
           }
           onClick={() => setTab("seguranca")}
         >
           Segurança
           {securityData?.nao_revisadas > 0
             ? ` (${securityData.nao_revisadas})`
             : ""}
         </button>
 
         <button
           className={
             tab === "risco"
               ? "primary small"
               : "ghost"
           }
           onClick={() => setTab("risco")}
         >
           Risco e Reincidência
         </button>

         <button
           className={
             tab === "financeiro"
               ? "primary small"
               : "ghost"
           }
           onClick={() => setTab("financeiro")}
         >
           Financeiro
         </button>
       </div>
 
       {loading && (
         <div className="notice">
           Carregando administração...
         </div>
       )}
 
       {!loading && tab === "financeiro" && (
         <section>
           <div className="eyebrow">
             FINANCEIRO REAL ME
           </div>
           <h2>Visão financeira da plataforma</h2>

           {!financeData ? (
             <div className="notice">
               Não foi possível carregar os dados financeiros.
               Verifique se a Edge Function
               <strong> admin-obter-financeiro </strong>
               está publicada.
             </div>
           ) : (
             <>
               <div className="grid" style={{ marginTop: 18 }}>
                 <article className="card">
                   <div className="eyebrow">
                     FATURAMENTO BRUTO
                   </div>
                   <div className="price">
                     {adminMoneyFromCents(
                       financeData?.resumo
                         ?.faturamento_bruto_centavos
                     )}
                   </div>
                   <p className="muted">
                     Atendimentos pagos registrados.
                   </p>
                 </article>

                 <article className="card">
                   <div className="eyebrow">
                     RECEITA REAL ME
                   </div>
                   <div className="price">
                     {adminMoneyFromCents(
                       financeData?.resumo
                         ?.comissao_realme_centavos
                     )}
                   </div>
                   <p className="muted">
                     Comissão da plataforma sobre atendimentos pagos.
                   </p>
                 </article>

                 <article className="card">
                   <div className="eyebrow">
                     PROFISSIONAIS
                   </div>
                   <div className="price">
                     {adminMoneyFromCents(
                       financeData?.resumo
                         ?.valor_profissionais_centavos
                     )}
                   </div>
                   <p className="muted">
                     Valor destinado aos profissionais.
                   </p>
                 </article>

                 <article className="card">
                   <div className="eyebrow">
                     DISPONÍVEL PARA REPASSE
                   </div>
                   <div className="price">
                     {adminMoneyFromCents(
                       financeData?.resumo
                         ?.saldo_disponivel_repasses_centavos
                     )}
                   </div>
                   <p className="muted">
                     Soma dos saldos disponíveis nas carteiras profissionais.
                   </p>
                 </article>

                 <article className="card">
                   <div className="eyebrow">
                     JÁ REPASSADO
                   </div>
                   <div className="price">
                     {adminMoneyFromCents(
                       financeData?.resumo
                         ?.total_repassado_centavos
                     )}
                   </div>
                   <p className="muted">
                     Total já registrado como repassado.
                   </p>
                 </article>

                 <article className="card">
                   <div className="eyebrow">
                     AGUARDANDO PAGAMENTO
                   </div>
                   <div className="price">
                     {adminMoneyFromCents(
                       financeData?.resumo
                         ?.aguardando_pagamento_centavos
                     )}
                   </div>
                   <p className="muted">
                     {Number(
                       financeData?.resumo
                         ?.pagamentos_pendentes || 0
                     )} pagamento(s) pendente(s).
                   </p>
                 </article>
               </div>

               <section style={{ marginTop: 30 }}>
                 <h2>Assinaturas Premium</h2>

                 <div className="grid">
                   <article className="card">
                     <div className="eyebrow">ATIVAS</div>
                     <div className="price">
                       {Number(
                         financeData?.resumo?.premium_ativas || 0
                       )}
                     </div>
                   </article>

                   <article className="card">
                     <div className="eyebrow">PENDENTES</div>
                     <div className="price">
                       {Number(
                         financeData?.resumo?.premium_pendentes || 0
                       )}
                     </div>
                   </article>

                   <article className="card">
                     <div className="eyebrow">
                       CANCELADAS / INATIVAS
                     </div>
                     <div className="price">
                       {Number(
                         financeData?.resumo?.premium_inativas || 0
                       )}
                     </div>
                   </article>

                   <article className="card">
                     <div className="eyebrow">
                       REEMBOLSOS
                     </div>
                     <div className="price">
                       {adminMoneyFromCents(
                         financeData?.resumo
                           ?.reembolsado_centavos
                       )}
                     </div>
                   </article>
                 </div>
               </section>

               <section style={{ marginTop: 30 }}>
                 <h2>Carteiras profissionais</h2>

                 {financeData?.carteiras?.length ? (
                   <div className="grid">
                     {financeData.carteiras.map((wallet) => (
                       <article
                         className="card"
                         key={wallet.profissional_id}
                       >
                         <div className="eyebrow">
                           PROFISSIONAL
                         </div>
                         <h3>
                           {wallet.profissional_nome ||
                             "Profissional"}
                         </h3>

                         {wallet.profissional_email && (
                           <p className="muted">
                             {wallet.profissional_email}
                           </p>
                         )}

                         <p>
                           <strong>Disponível:</strong>{" "}
                           {adminMoneyFromCents(
                             wallet.saldo_disponivel_centavos
                           )}
                         </p>

                         <p>
                           <strong>Pendente:</strong>{" "}
                           {adminMoneyFromCents(
                             wallet.saldo_pendente_centavos
                           )}
                         </p>

                         <p>
                           <strong>Já repassado:</strong>{" "}
                           {adminMoneyFromCents(
                             wallet.total_repassado_centavos
                           )}
                         </p>
                       </article>
                     ))}
                   </div>
                 ) : (
                   <p className="muted">
                     Nenhuma carteira profissional com movimentação.
                   </p>
                 )}
               </section>

               <section style={{ marginTop: 30 }}>
                 <h2>Pagamentos de atendimentos</h2>

                 {financeData?.pagamentos?.length ? (
                   <div className="grid">
                     {financeData.pagamentos.map((payment) => (
                       <article
                         className="card"
                         key={payment.id}
                       >
                         <div className="eyebrow">
                           {paymentAdminLabel(payment.status)}
                         </div>

                         <h3>
                           {adminMoneyFromCents(
                             payment.valor_bruto_centavos
                           )}
                         </h3>

                         <p>
                           <strong>Profissional:</strong>{" "}
                           {payment.profissional_nome ||
                             "Profissional"}
                         </p>

                         <p>
                           <strong>Comissão Real Me:</strong>{" "}
                           {adminMoneyFromCents(
                             payment.comissao_centavos
                           )}
                         </p>

                         <p>
                           <strong>Profissional recebe:</strong>{" "}
                           {adminMoneyFromCents(
                             payment.valor_profissional_centavos
                           )}
                         </p>

                         {payment.usuario_email && (
                           <p className="muted">
                             Usuário: {payment.usuario_email}
                           </p>
                         )}

                         <p className="muted">
                           {adminDate(
                             payment.pago_em ||
                               payment.updated_at ||
                               payment.created_at
                           )}
                         </p>
                       </article>
                     ))}
                   </div>
                 ) : (
                   <p className="muted">
                     Nenhum pagamento de atendimento registrado.
                   </p>
                 )}
               </section>

               <section style={{ marginTop: 30 }}>
                 <h2>Histórico de assinaturas Premium</h2>

                 {financeData?.assinaturas?.length ? (
                   <div className="grid">
                     {financeData.assinaturas.map((subscription) => (
                       <article
                         className="card"
                         key={subscription.id}
                       >
                         <div className="eyebrow">
                           {subscriptionAdminLabel(
                             subscription.status
                           )}
                         </div>

                         <h3>
                           {subscription.email ||
                             "Usuário Premium"}
                         </h3>

                         <div className="chips">
                           <span>
                             {subscription.ciclo || "mensal"}
                           </span>
                           <span>
                             {subscription.gateway ||
                               "mercadopago"}
                           </span>
                         </div>

                         <p className="muted">
                           Início:{" "}
                           {adminDate(
                             subscription.inicio_em ||
                               subscription.created_at
                           )}
                         </p>

                         {subscription.fim_periodo_em && (
                           <p className="muted">
                             Próximo período:{" "}
                             {adminDate(
                               subscription.fim_periodo_em
                             )}
                           </p>
                         )}
                       </article>
                     ))}
                   </div>
                 ) : (
                   <p className="muted">
                     Nenhuma assinatura Premium registrada.
                   </p>
                 )}
               </section>

               <section style={{ marginTop: 30 }}>
                 <h2>Repasses</h2>

                 {financeData?.repasses?.length ? (
                   <div className="grid">
                     {financeData.repasses.map((payout) => {
                       const destino =
                         payout.destino_repasse || {}

                       return (
                         <article
                           className="card"
                           key={payout.id}
                         >
                           <div className="eyebrow">
                             {payout.status || "pendente"}
                           </div>

                           <h3>
                             {adminMoneyFromCents(
                               payout.valor_centavos
                             )}
                           </h3>

                           <p>
                             <strong>Profissional:</strong>{" "}
                             {payout.profissional_nome ||
                               "Profissional"}
                           </p>

                           {destino.chave_pix && (
                             <div className="notice">
                               <strong>PIX:</strong>{" "}
                               {destino.chave_pix}
                               <br />
                               <strong>Tipo:</strong>{" "}
                               {destino.tipo_chave_pix ||
                                 "-"}
                               <br />
                               <strong>Titular:</strong>{" "}
                               {destino.titular_nome ||
                                 "-"}
                               {destino.titular_documento && (
                                 <>
                                   <br />
                                   <strong>
                                     Documento:
                                   </strong>{" "}
                                   {
                                     destino.titular_documento
                                   }
                                 </>
                               )}
                             </div>
                           )}

                           <p className="muted">
                             Solicitado:{" "}
                             {adminDate(
                               payout.solicitado_em ||
                                 payout.created_at
                             )}
                           </p>

                           {["pendente", "processando"].includes(
                             payout.status
                           ) && (
                             <div
                               style={{
                                 display: "flex",
                                 gap: 10,
                                 flexWrap: "wrap",
                                 marginTop: 14,
                               }}
                             >
                               <button
                                 className="primary small"
                                 disabled={
                                   busyId ===
                                   `payout-${payout.id}`
                                 }
                                 onClick={() =>
                                   processarRepasseAdmin(
                                     payout,
                                     "pago"
                                   )
                                 }
                               >
                                 Marcar como pago
                               </button>

                               <button
                                 className="ghost"
                                 disabled={
                                   busyId ===
                                   `payout-${payout.id}`
                                 }
                                 onClick={() =>
                                   processarRepasseAdmin(
                                     payout,
                                     "cancelado"
                                   )
                                 }
                               >
                                 Cancelar e devolver saldo
                               </button>
                             </div>
                           )}

                           {payout.processado_em && (
                             <p className="muted">
                               Processado:{" "}
                               {adminDate(
                                 payout.processado_em
                               )}
                             </p>
                           )}
                         </article>
                       )
                     })}
                   </div>
                 ) : (
                   <p className="muted">
                     Nenhum repasse solicitado ou processado.
                   </p>
                 )}
               </section>
             </>
           )}
         </section>
       )}

       {!loading && tab === "contas" && (
         <>
           <div className="form">
             <label>
               Buscar conta
               <input
                 value={search}
                 onChange={(event) =>
                   setSearch(event.target.value)
                 }
                 placeholder="Nome, e-mail, profissão..."
               />
             </label>
           </div>
 
           <p className="muted">
             {filteredAccounts.length} conta
             {filteredAccounts.length === 1 ? "" : "s"} encontrada
             {filteredAccounts.length === 1 ? "" : "s"}.
           </p>
 
           <div className="grid">
             {filteredAccounts.map((account) => (
               <ContaCard
                 key={account.id}
                 account={account}
               />
             ))}
           </div>
         </>
       )}
 
       {!loading && tab === "pendentes" && (
         <section>
           <h2>
             Profissionais aguardando aprovação
           </h2>
 
           {pendingProfessionals.length === 0 ? (
             <p className="muted">
               Nenhum cadastro profissional pendente.
             </p>
           ) : (
             <div className="grid">
               {pendingProfessionals.map(
                 (professional) => (
                   <article
                     className="card"
                     key={professional.id}
                   >
                     <div className="eyebrow">
                       {professional.status_verificacao ||
                         "pendente"}
                     </div>
 
                     <h3>
                       {cleanDbText(
                         professional.nome_completo
                       ) ||
                         professional.profissao ||
                         "Profissional"}
                     </h3>
 
                     <p>
                       <strong>E-mail:</strong>{" "}
                       {cleanDbText(
                         professional.email
                       ) || "Não informado"}
                     </p>
 
                     <p>
                       <strong>Telefone/WhatsApp:</strong>{" "}
                       {cleanDbText(
                         professional.telefone_whatsapp
                       ) || "Não informado"}
                     </p>
 
                     <p>
                       <strong>Profissão:</strong>{" "}
                       {cleanDbText(
                         professional.profissao
                       ) || "Não informada"}
                     </p>
 
                     <p>
                       <strong>Especialidade:</strong>{" "}
                       {cleanDbText(
                         professional.especialidade
                       ) || "Não informada"}
                     </p>
 
                     <p>
                       <strong>Registro:</strong>{" "}
                       {cleanDbText(
                         professional.registro_profissional
                       ) || "Não informado"}
                     </p>
 
                     <div
                       style={{
                         display: "flex",
                         gap: 10,
                         flexWrap: "wrap",
                         marginTop: 16,
                       }}
                     >
                       <button
                         className="primary small"
                         disabled={
                           busyId === professional.id
                         }
                         onClick={() =>
                           revisarProfissional(
                             professional.id,
                             "aprovar"
                           )
                         }
                       >
                         Aprovar
                       </button>
 
                       <button
                         className="ghost"
                         disabled={
                           busyId === professional.id
                         }
                         onClick={() =>
                           revisarProfissional(
                             professional.id,
                             "reprovar"
                           )
                         }
                       >
                         Reprovar
                       </button>
                     </div>
                   </article>
                 )
               )}
             </div>
           )}
         </section>
       )}
 
       {!loading && tab === "avaliacoes" && (
         <section>
           <h2>Avaliações pendentes</h2>
 
           {reviewsData?.avaliacoes?.length === 0 && (
             <p className="muted">
               Nenhuma avaliação pendente.
             </p>
           )}
 
           {reviewsData?.avaliacoes?.length > 0 && (
             <div className="grid">
               {reviewsData.avaliacoes.map((review) => (
                 <article
                   className="card"
                   key={review.id}
                 >
                   <h3>Nota {review.nota}/5</h3>
                   <p>
                     {review.comentario ||
                       "Sem comentário."}
                   </p>
                   <small>
                     {review.service_request_id}
                   </small>
                 </article>
               ))}
             </div>
           )}
         </section>
       )}
 
       {!loading && tab === "risco" && (
         <section>
           <h2>Risco e Reincidência</h2>
 
           <p className="muted">
             Visão consolidada das contas que tiveram mensagens
             sinalizadas pelo sistema de segurança. A classificação
             auxilia a análise administrativa e não suspende contas
             automaticamente.
           </p>
 
           {!riskData?.contas?.length ? (
             <div className="notice">
               Nenhuma conta possui ocorrências de risco registradas.
             </div>
           ) : (
             <div className="grid">
               {riskData.contas.map((account) => {
                 const name =
                   cleanDbText(account.nome_profissional) ||
                   cleanDbText(account.apelido) ||
                   cleanDbText(account.email) ||
                   "Conta"
 
                 const level =
                   cleanDbText(account.nivel_risco) ||
                   "baixo"
 
                 return (
                   <article className="card" key={account.user_id}>
                     <div className="eyebrow">
                       RISCO {level.toUpperCase()}
                     </div>
 
                     <h3>{name}</h3>
 
                     <p>
                       <strong>Tipo de conta:</strong>{" "}
                       {account.tipo_conta || "não identificado"}
                     </p>
 
                     {account.profissao && (
                       <p>
                         <strong>Profissão:</strong>{" "}
                         {account.profissao}
                       </p>
                     )}
 
                     {account.email && (
                       <p>
                         <strong>E-mail:</strong>{" "}
                         {account.email}
                       </p>
                     )}
 
                     <div className="notice">
                       <strong>Últimos 30 dias</strong>
                       <br />
                       Ocorrências: {account.ocorrencias_30_dias ?? 0}
                       <br />
                       Pontos: {account.pontos_30_dias ?? 0}
                     </div>
 
                     <p style={{ marginTop: 12 }}>
                       <strong>Total histórico:</strong>{" "}
                       {account.total_ocorrencias ?? 0} ocorrência(s)
                     </p>
 
                     <p>
                       <strong>Pontuação histórica:</strong>{" "}
                       {account.pontos_total ?? 0}
                     </p>
 
                     <p>
                       <strong>Classificação:</strong>{" "}
                       {level === "alto"
                         ? "Alto risco"
                         : level === "medio"
                         ? "Médio risco"
                         : "Baixo risco"}
                     </p>
 
                     <p className="muted">
                       <strong>Última ocorrência:</strong>{" "}
                       {account.ultima_ocorrencia_em
                         ? new Date(
                             account.ultima_ocorrencia_em
                           ).toLocaleString("pt-BR")
                         : "Sem registro"}
                     </p>
 
                     <div
                       style={{
                         display: "flex",
                         gap: 10,
                         flexWrap: "wrap",
                       }}
                     >
                       <button
                         className="primary small"
                         onClick={() => abrirAcoesConta(account)}
                       >
                         Aplicar ação
                       </button>
 
                       <button
                         className="ghost"
                         onClick={() => setTab("seguranca")}
                       >
                         Ver ocorrências
                       </button>
                     </div>
                   </article>
                 )
               })}
             </div>
           )}
         </section>
       )}
 
       {!loading && tab === "seguranca" && (
         <section>
           <h2>Segurança do chat</h2>
 
           <p className="muted">
             Aqui aparecem tentativas bloqueadas de compartilhar
             contatos, links, pagamentos ou levar o atendimento
             para fora do Real Me.
           </p>
 
           {!securityData?.ocorrencias?.length ? (
             <div className="notice">
               Nenhuma ocorrência de segurança registrada.
             </div>
           ) : (
             <div className="grid">
               {securityData.ocorrencias.map((flag) => {
                 const sender = flag.remetente || {}
                 const senderName =
                   cleanDbText(sender.nome_profissional) ||
                   cleanDbText(sender.apelido) ||
                   cleanDbText(sender.email) ||
                   "Conta"
 
                 return (
                   <article className="card" key={flag.id}>
                     <div className="eyebrow">
                       {flag.revisado_admin
                         ? "REVISADA"
                         : "NOVA OCORRÊNCIA"}
                     </div>
 
                     <h3>{flag.tipo_risco}</h3>
 
                     <p>
                       <strong>Nível:</strong>{" "}
                       {flag.nivel_risco}
                     </p>
 
                     <p>
                       <strong>Remetente:</strong>{" "}
                       {senderName}
                     </p>
 
                     <p>
                       <strong>Tipo de conta:</strong>{" "}
                       {sender.tipo_conta || "não identificado"}
                     </p>
 
                     {sender.email && (
                       <p>
                         <strong>E-mail:</strong>{" "}
                         {sender.email}
                       </p>
                     )}
 
                     <p>
                       <strong>Ação:</strong>{" "}
                       {flag.acao_tomada}
                     </p>
 
                     <p>
                       <strong>Detecção:</strong>{" "}
                       {flag.origem_deteccao}
                     </p>
 
                     {flag.trecho_detectado && (
                       <div className="notice">
                         <strong>Trecho bloqueado:</strong>
                         <br />
                         {flag.trecho_detectado}
                       </div>
                     )}
 
                     <p className="muted" style={{ marginTop: 12 }}>
                       {flag.created_at
                         ? new Date(flag.created_at).toLocaleString("pt-BR")
                         : ""}
                     </p>
 
                     {!flag.revisado_admin ? (
                       <button
                         className="primary small"
                         disabled={busyId === flag.id}
                         onClick={() => revisarOcorrencia(flag.id)}
                       >
                         {busyId === flag.id
                           ? "Salvando..."
                           : "Marcar como revisada"}
                       </button>
                     ) : (
                       <div className="notice">
                         Revisada pelo administrador.
                       </div>
                     )}
                   </article>
                 )
               })}
             </div>
           )}
         </section>
       )}
 
       {adminActionTarget && (
         <div
           style={{
             position: "fixed",
             inset: 0,
             background: "rgba(0,0,0,.72)",
             zIndex: 10000,
             display: "grid",
             placeItems: "center",
             padding: 20,
           }}
         >
           <div
             className="card"
             style={{
               width: "min(780px, 96vw)",
               maxHeight: "90vh",
               overflowY: "auto",
             }}
           >
             <div className="eyebrow">AÇÃO ADMINISTRATIVA</div>
             <h2>
               {cleanDbText(adminActionTarget.nome_profissional) ||
                 cleanDbText(adminActionTarget.apelido) ||
                 cleanDbText(adminActionTarget.email) ||
                 "Conta"}
             </h2>
 
             <div className="form">
               <label>
                 Ação
                 <select
                   value={adminAction}
                   onChange={(event) =>
                     setAdminAction(event.target.value)
                   }
                 >
                   <option value="advertencia">Advertência</option>
                   <option value="restringir_chat">Restringir chat</option>
                   <option value="suspender_conta">Suspender conta</option>
                   <option value="remover_restricao_chat">
                     Remover restrição de chat
                   </option>
                   <option value="reativar_conta">Reativar conta</option>
                   <option value="normalizar_conta">Normalizar conta</option>
                 </select>
               </label>
 
               {["restringir_chat", "suspender_conta"].includes(adminAction) && (
                 <label>
                   Até quando? (opcional)
                   <input
                     type="datetime-local"
                     value={adminUntil}
                     onChange={(event) =>
                       setAdminUntil(event.target.value)
                     }
                   />
                 </label>
               )}
 
               <label>
                 Motivo
                 <textarea
                   rows="4"
                   value={adminReason}
                   onChange={(event) =>
                     setAdminReason(event.target.value)
                   }
                   placeholder="Explique o motivo da decisão administrativa..."
                   required
                 />
               </label>
             </div>
 
             {adminHistory?.restricao && (
               <div className="notice" style={{ marginTop: 14 }}>
                 <strong>Estado atual</strong>
                 <br />
                 Chat restrito:{" "}
                 {adminHistory.restricao.chat_restrito ? "Sim" : "Não"}
                 <br />
                 Conta suspensa:{" "}
                 {adminHistory.restricao.conta_suspensa ? "Sim" : "Não"}
                 <br />
                 {adminHistory.restricao.motivo_atual && (
                   <>
                     Motivo atual: {adminHistory.restricao.motivo_atual}
                   </>
                 )}
               </div>
             )}
 
             {adminHistory?.acoes?.length > 0 && (
               <div style={{ marginTop: 18 }}>
                 <h3>Histórico administrativo</h3>
 
                 {adminHistory.acoes.slice(0, 10).map((item) => (
                   <div
                     className="notice"
                     key={item.id}
                     style={{ marginBottom: 8 }}
                   >
                     <strong>{item.acao}</strong>
                     <br />
                     {item.motivo}
                     <br />
                     <span className="muted">
                       {item.created_at
                         ? new Date(item.created_at).toLocaleString("pt-BR")
                         : ""}
                     </span>
                   </div>
                 ))}
               </div>
             )}
 
             <div
               style={{
                 display: "flex",
                 gap: 10,
                 flexWrap: "wrap",
                 marginTop: 18,
               }}
             >
               <button
                 className="primary"
                 disabled={busyId === adminActionTarget.user_id}
                 onClick={aplicarAcaoAdministrativa}
               >
                 {busyId === adminActionTarget.user_id
                   ? "Aplicando..."
                   : "Confirmar ação"}
               </button>
 
               <button
                 className="ghost"
                 disabled={busyId === adminActionTarget.user_id}
                 onClick={() => {
                   setAdminActionTarget(null)
                   setAdminHistory(null)
                   setAdminReason("")
                   setAdminUntil("")
                 }}
               >
                 Fechar
               </button>
             </div>
           </div>
         </div>
       )}
 
       {editingId && draft && (
         <div
           style={{
             position: "fixed",
             inset: 0,
             background: "rgba(0,0,0,.72)",
             zIndex: 10000,
             display: "grid",
             placeItems: "center",
             padding: 20,
           }}
         >
           <div
             className="card"
             style={{
               width: "min(780px, 96vw)",
               maxHeight: "90vh",
               overflowY: "auto",
             }}
           >
             <div className="eyebrow">
               EDITAR CONTA
             </div>
             <h2>
               {draft.nome_completo ||
                 draft.apelido ||
                 draft.email}
             </h2>
 
             <div className="form">
               <label>
                 E-mail
                 <input
                   type="email"
                   value={draft.email}
                   onChange={(event) =>
                     setDraftField(
                       "email",
                       event.target.value
                     )
                   }
                 />
               </label>
 
               <label>
                 Nome/apelido do usuário
                 <input
                   value={draft.apelido}
                   onChange={(event) =>
                     setDraftField(
                       "apelido",
                       event.target.value
                     )
                   }
                 />
               </label>
 
               <label>
                 Tipo de conta
                 <select
                   value={draft.tipo_conta}
                   onChange={(event) =>
                     setDraftField(
                       "tipo_conta",
                       event.target.value
                     )
                   }
                 >
                   <option value="usuario">
                     Usuário
                   </option>
                   <option value="profissional">
                     Profissional
                   </option>
                   <option value="admin">
                     Admin
                   </option>
                 </select>
               </label>
 
               <label className="check">
                 <input
                   type="checkbox"
                   checked={draft.ativo}
                   onChange={(event) =>
                     setDraftField(
                       "ativo",
                       event.target.checked
                     )
                   }
                 />
                 Conta ativa
               </label>
 
               <label>
                 Cidade
                 <input
                   value={draft.cidade}
                   onChange={(event) =>
                     setDraftField(
                       "cidade",
                       event.target.value
                     )
                   }
                 />
               </label>
 
               <label>
                 Estado
                 <input
                   value={draft.estado}
                   onChange={(event) =>
                     setDraftField(
                       "estado",
                       event.target.value
                     )
                   }
                 />
               </label>
 
               {draft.profissional && (
                 <>
                   <h3>Dados profissionais</h3>
 
                   <label>
                     Nome completo
                     <input
                       value={draft.nome_completo}
                       onChange={(event) =>
                         setDraftField(
                           "nome_completo",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Telefone / WhatsApp privado
                     <input
                       value={
                         draft.telefone_whatsapp
                       }
                       onChange={(event) =>
                         setDraftField(
                           "telefone_whatsapp",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Profissão
                     <input
                       value={draft.profissao}
                       onChange={(event) =>
                         setDraftField(
                           "profissao",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Especialidade
                     <input
                       value={draft.especialidade}
                       onChange={(event) =>
                         setDraftField(
                           "especialidade",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Registro profissional
                     <input
                       value={
                         draft.registro_profissional
                       }
                       onChange={(event) =>
                         setDraftField(
                           "registro_profissional",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Biografia
                     <textarea
                       rows="4"
                       value={draft.bio}
                       onChange={(event) =>
                         setDraftField(
                           "bio",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Cidade de atendimento
                     <input
                       value={
                         draft.cidade_atendimento
                       }
                       onChange={(event) =>
                         setDraftField(
                           "cidade_atendimento",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Estado de atendimento
                     <input
                       value={
                         draft.estado_atendimento
                       }
                       onChange={(event) =>
                         setDraftField(
                           "estado_atendimento",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Valor da consulta
                     <input
                       type="number"
                       min="0"
                       step="0.01"
                       value={
                         draft.valor_consulta
                       }
                       onChange={(event) =>
                         setDraftField(
                           "valor_consulta",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label>
                     Anos de experiência
                     <input
                       type="number"
                       min="0"
                       value={
                         draft.anos_experiencia
                       }
                       onChange={(event) =>
                         setDraftField(
                           "anos_experiencia",
                           event.target.value
                         )
                       }
                     />
                   </label>
 
                   <label className="check">
                     <input
                       type="checkbox"
                       checked={
                         draft.atende_online
                       }
                       onChange={(event) =>
                         setDraftField(
                           "atende_online",
                           event.target.checked
                         )
                       }
                     />
                     Atendimento online
                   </label>
 
                   <label className="check">
                     <input
                       type="checkbox"
                       checked={
                         draft.atende_presencial
                       }
                       onChange={(event) =>
                         setDraftField(
                           "atende_presencial",
                           event.target.checked
                         )
                       }
                     />
                     Atendimento presencial
                   </label>
 
                   <label className="check">
                     <input
                       type="checkbox"
                       checked={draft.aprovado}
                       onChange={(event) =>
                         setDraftField(
                           "aprovado",
                           event.target.checked
                         )
                       }
                     />
                     Profissional aprovado
                   </label>
 
                   <label>
                     Status de verificação
                     <select
                       value={
                         draft.status_verificacao
                       }
                       onChange={(event) =>
                         setDraftField(
                           "status_verificacao",
                           event.target.value
                         )
                       }
                     >
                       <option value="pendente">
                         Pendente
                       </option>
                       <option value="aprovado">
                         Aprovado
                       </option>
                       <option value="reprovado">
                         Reprovado
                       </option>
                     </select>
                   </label>
                 </>
               )}
             </div>
 
             <div
               style={{
                 display: "flex",
                 gap: 10,
                 flexWrap: "wrap",
                 marginTop: 18,
               }}
             >
               <button
                 className="primary"
                 disabled={
                   busyId === draft.user_id
                 }
                 onClick={salvarEdicao}
               >
                 {busyId === draft.user_id
                   ? "Salvando..."
                   : "Salvar alterações"}
               </button>
 
               <button
                 className="ghost"
                 disabled={
                   busyId === draft.user_id
                 }
                 onClick={() => {
                   setEditingId(null)
                   setDraft(null)
                 }}
               >
                 Cancelar
               </button>
             </div>
           </div>
         </div>
       )}
     </section>
   )
 }
 
 function AccessDenied({ title = "Acesso restrito", message }) {
   return (
     <section className="panel">
       <div className="eyebrow">REAL ME</div>
       <h1>{title}</h1>
       <p className="muted">
         {message || "Sua conta não possui permissão para acessar esta área."}
       </p>
       <button className="primary" onClick={() => navigate(routes.home)}>
         Voltar ao início
       </button>
     </section>
   )
 }
 
 function NotFound() {
   return (
     <section className="panel">
       <div className="eyebrow">REAL ME</div>
       <h1>Página não encontrada</h1>
       <p className="muted">A rota informada não existe no aplicativo.</p>
       <button className="primary" onClick={() => navigate(routes.home)}>
         Ir para o início
       </button>
     </section>
   )
 }
 
 function App() {
   const { path, search } = useLocation()
   const { session, loading } = useSession()
   const access = useAccessProfile(session)
   const accountStatus = useAccountStatus(session)
 
   useEffect(() => {
     if (loading) return
 
     const publicRoutes = [
       routes.landing,
       routes.login,
       routes.cadastro,
       routes.esqueciSenha,
       routes.redefinirSenha,
       routes.planos,
       ...publicInfoRoutes,
     ]
 
     if (!session && !publicRoutes.includes(path)) {
       navigate(routes.login)
       return
     }
 
     if (
       session &&
       [routes.login, routes.cadastro, routes.esqueciSenha].includes(path)
     ) {
       navigate(routes.home)
     }
   }, [session, loading, path])
 
   if (loading || (session && accountStatus.loading)) {
     return <div className="center">Carregando...</div>
   }
 
   if (
     session &&
     accountStatus.error &&
     access?.isActive !== false
   ) {
     return (
       <section className="auth-wrap">
         <div className="auth-card">
           <div className="eyebrow">REAL ME</div>
           <h1>Verificando sua conta</h1>
           <div className="notice">
             {accountStatus.error}
           </div>
           <p className="muted">
             Por segurança, o acesso privado não será liberado
             enquanto o status administrativo da conta não puder
             ser confirmado.
           </p>
           <button
             className="primary"
             onClick={() => accountStatus.refresh()}
           >
             Tentar novamente
           </button>
           <button
             className="ghost"
             style={{ marginTop: 10 }}
             onClick={async () => {
               await supabase.auth.signOut()
               window.location.replace(routes.landing)
             }}
           >
             Sair
           </button>
         </div>
       </section>
     )
   }
 
   if (
     session &&
     (
       accountStatus?.restriction?.conta_suspensa === true ||
       access?.isActive === false
     )
   ) {
     return (
       <SuspendedAccount
         session={session}
         restriction={
           accountStatus?.restriction || {
             conta_suspensa: true,
             conta_suspensa_ate: null,
             motivo_atual:
               "Sua conta está temporariamente suspensa pela administração.",
           }
         }
       />
     )
   }
 
   let component
 
   if (!session) {
     if (path === routes.landing) {
       component = <Landing session={session} />
     } else if (path === routes.planos) {
       component = <Planos session={session} />
     } else if (path === routes.cadastro) {
       component = <Cadastro />
     } else if (path === routes.esqueciSenha) {
       component = <EsqueciSenha />
     } else if (path === routes.redefinirSenha) {
       component = <RedefinirSenha />
     } else if (publicInfoRoutes.includes(path)) {
       component = <PublicInfoPage path={path} />
     } else {
       component = <Login />
     }
   } else {
     switch (path) {
       case routes.landing:
         component = <Landing session={session} />
         break
       case routes.redefinirSenha:
         component = <RedefinirSenha />
         break
       case routes.planos:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <Planos session={session} />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="Os planos Free e Premium são destinados às contas de usuário."
           />
         )
         break
       case routes.home:
         component = <Home access={access} />
         break
       case routes.relato:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <NovoRelato />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="O DeepMatch está disponível para contas de usuário."
           />
         )
         break
       case routes.matches:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <MeusMatches />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="Meus Matches está disponível para contas de usuário."
           />
         )
         break
       case routes.ia:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <IA />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="A IA de apoio está disponível para contas de usuário."
           />
         )
         break
       case routes.biblioteca:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <Biblioteca />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="A biblioteca está disponível para contas de usuário."
           />
         )
         break
       case routes.profissionais:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <Profissionais />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="A busca de profissionais está disponível para contas de usuário."
           />
         )
         break
       case routes.profissional:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <ProfissionalDetalhe search={search} />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="Perfis de atendimento estão disponíveis para contas de usuário."
           />
         )
         break
       case routes.perfil:
         component = <MeuPerfil session={session} access={access} />
         break
       case routes.cadastroProfissional:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <CadastroProfissional session={session} />
         ) : (
           <AccessDenied
             title="Cadastro profissional"
             message="O cadastro profissional deve ser iniciado a partir de uma conta de usuário."
           />
         )
         break
       case routes.painelProfissional:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isProfessional ? (
           <PainelProfissional session={session} />
         ) : (
           <AccessDenied
             title="Área exclusiva para profissionais"
             message="Cadastre seu perfil profissional e aguarde a configuração necessária para acessar este painel."
           />
         )
         break
       case routes.atendimentos:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <MeusAtendimentos session={session} />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="Meus Atendimentos mostra as solicitações feitas pela conta de usuário."
           />
         )
         break
       case routes.financeiroUsuario:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser ? (
           <FinanceiroUsuario />
         ) : (
           <AccessDenied
             title="Área exclusiva do usuário"
             message="Esta área mostra apenas os seus pagamentos e assinaturas."
           />
         )
         break
       case routes.chat:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isUser || access.isProfessional ? (
           <ChatSeguro session={session} search={search} />
         ) : (
           <AccessDenied
             title="Chat Seguro"
             message="O Chat Seguro está disponível apenas para usuários e profissionais envolvidos no atendimento."
           />
         )
         break
       case routes.privacidade:
       case routes.termos:
       case routes.seguranca:
       case routes.diretrizes:
       case routes.denunciar:
       case routes.contato:
       case routes.sobreIA:
       case routes.meusDados:
         component = <PublicInfoPage path={path} />
         break
       case routes.admin:
         component = access.loading ? (
           <div className="center">Verificando acesso...</div>
         ) : access.isAdmin ? (
           <Admin session={session} />
         ) : (
           <AccessDenied
             title="Área administrativa"
             message="Sua conta não possui permissão administrativa."
           />
         )
         break
       default:
         component = <NotFound />
         break
     }
   }
 
   return (
     <Shell
       session={session}
       access={access}
       accountStatus={accountStatus}
     >
       <PageErrorBoundary resetKey={`${path}${search}`}>
         {component}
       </PageErrorBoundary>
     </Shell>
   )
 }
 
 createRoot(document.getElementById("root")).render(
   <React.StrictMode>
     <App />
   </React.StrictMode>
 )