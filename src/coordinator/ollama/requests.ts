// The only door from the window to the local model server: every request is validated again here (Constitution V)
// and answers with a plain value; a malformed one does nothing.
import { z } from 'zod'
import type { OllamaRequest } from '../../shared/ollama/types'
import type { OllamaServer } from './server'

const Model = z.object({ model: z.string().max(200) })
const Uninstall = z.object({ deleteModels: z.boolean() })

const MODELS_TIMEOUT_MS = 15_000

export async function handleOllamaRequest(server: OllamaServer, request: OllamaRequest): Promise<unknown> {
  switch (request.method) {
    case 'ollama.status':
      return server.status()
    case 'ollama.install':
      await server.install()
      return null
    case 'ollama.update':
      await server.update()
      return null
    case 'ollama.cancel':
      server.cancel()
      return null
    case 'ollama.start':
      await server.start()
      return null
    case 'ollama.stop':
      await server.stop()
      return null
    case 'ollama.test':
      return server.testConnection()
    case 'ollama.models':
      return server.models(AbortSignal.timeout(MODELS_TIMEOUT_MS))
    case 'ollama.pull': {
      const input = Model.safeParse(request)
      return input.success ? server.pull(input.data.model) : { ok: false, reason: 'malformed' }
    }
    case 'ollama.pullCancel':
      server.pullCancel()
      return null
    case 'ollama.remove': {
      const input = Model.safeParse(request)
      return input.success ? server.remove(input.data.model) : { ok: false }
    }
    case 'ollama.setDefault': {
      const input = Model.safeParse(request)
      return input.success ? server.setDefault(input.data.model) : { ok: false }
    }
    case 'ollama.uninstall': {
      const input = Uninstall.safeParse(request)
      if (input.success) await server.uninstall(input.data)
      return null
    }
    default:
      return null
  }
}
