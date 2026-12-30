import { createHash, timingSafeEqual } from 'node:crypto'

const segredo = () => process.env.MUZA_API_TOKEN?.trim()
export const resumo = (valor) => createHash('sha256').update(valor).digest('hex')
export const ativa = () => !!segredo()
export function autorizar(header) {
  const token = segredo()
  if (!token || typeof header !== 'string') return false
  return timingSafeEqual(Buffer.from(resumo(header)), Buffer.from(resumo('Bearer ' + token)))
}

export function janela() {
  if (!ativa()) return 0
  const segundos = Number(process.env.MUZA_JANELA_SEGUNDOS)
  return Number.isInteger(segundos) && segundos >= 1 && segundos <= 30 ? segundos : 10
}
