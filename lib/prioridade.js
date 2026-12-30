import { createHash, timingSafeEqual } from 'node:crypto'

const segredo = () => process.env.MUZA_API_TOKEN?.trim()
export const resumo = (valor) => createHash('sha256').update(valor).digest('hex')
export const ativa = () => !!segredo()
export function autorizar(header) {
  const token = segredo()
  if (!token || typeof header !== 'string') return false
  return timingSafeEqual(Buffer.from(resumo(header)), Buffer.from(resumo('Bearer ' + token)))
}

function segundos(valor, padrao, maximo) {
  const n = Number(valor)
  return Number.isInteger(n) && n >= 1 && n <= maximo ? n : padrao
}

export const prazoClaim = () => segundos(process.env.MUZA_CLAIM_SEGUNDOS, 180, 210)
