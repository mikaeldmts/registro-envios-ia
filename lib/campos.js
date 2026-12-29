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
