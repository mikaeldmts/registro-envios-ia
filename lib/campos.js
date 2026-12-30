export const transportadoras = ['J&T Express', 'Correios', 'Jadlog', 'Total Express', 'Outra']

export function identificador(valor) {
  if (typeof valor !== 'string') return null
  const texto = valor.trim()
  return /^[A-Za-z0-9][A-Za-z0-9./_-]{0,79}$/.test(texto) ? texto : null
}

export const perfis = { nb: 'NB (J&T)', divine: 'Divine Pro' }
export const perfilValido = (valor) => typeof valor === 'string' && Object.hasOwn(perfis, valor)

// Só o administrador pode consultar sem restringir a operação.
export function escopo(user, filtro) {
  if (user.papel !== 'admin') return user.perfil
  return filtro === undefined || filtro === '' ? null : filtro
}

// Só nomes inequívocos podem determinar a operação. Não inferir pelo upload.
export function identificarTransportadora(valor) {
  if (typeof valor !== 'string') return null
  const nome = valor.trim().replace(/\s+/g, ' ')
  if (/^j\s*&\s*t(?:\s*express)?$/i.test(nome)) return 'J&T Express'
  if (/^total\s*express(?:\s*\/\s*divine pro)?$/i.test(nome)) return 'Total Express'
  return transportadoras.includes(nome) ? nome : null
}

export function operacao(transportadora) {
  if (transportadora === 'J&T Express') return 'nb'
  if (transportadora === 'Total Express') return 'divine'
  return null
}
