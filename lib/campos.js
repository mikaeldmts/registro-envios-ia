export const transportadoras = ['J&T Express', 'Correios', 'Jadlog', 'Total Express', 'Outra']

export function identificador(valor) {
  if (typeof valor !== 'string') return null
  const texto = valor.trim()
  return /^[A-Za-z0-9][A-Za-z0-9./_-]{0,79}$/.test(texto) ? texto : null
}
